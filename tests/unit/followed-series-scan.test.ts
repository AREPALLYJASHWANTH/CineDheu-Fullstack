import { describe, expect, it } from "vitest";
import { scanFollowedSeriesForNewEpisodes } from "@/services/notifications/followed-series";
import { newEpisodeNotificationId } from "@/lib/followed-series";

function harness(data: Record<string, unknown>, id = "series1", uid = "u1") {
  const writes: Array<{ patch: Record<string, unknown>; merge?: boolean }> = [];
  const doc = {
    id,
    data: () => data,
    ref: {
      parent: { parent: { id: uid } },
      set: async (patch: Record<string, unknown>, options?: { merge?: boolean }) => {
        writes.push({ patch, merge: options?.merge });
      }
    }
  };
  const db = {
    collectionGroup: () => ({
      limit: () => ({ get: async () => ({ size: 1, docs: [doc] }) })
    })
  };
  return { db, writes };
}

describe("followed-series scheduled scan", () => {
  it("creates a baseline without replaying existing episodes when no baseline exists", async () => {
    const { db, writes } = harness({ contentUrl: "https://example.test/show", title: "My Show", knownEpisodeIds: [] });
    const dispatched: unknown[] = [];
    const result = await scanFollowedSeriesForNewEpisodes(db as any, null, {
      fetchEpisodes: async () => ({ source: "", metadata: null, seasons: [], episodes: [{ id: "1" } as any] }),
      dispatchNotification: (async (...args: unknown[]) => {
        dispatched.push(args);
        return { created: true };
      }) as any
    });

    expect(result.baselinesCreated).toBe(1);
    expect(result.newEpisodes).toBe(0);
    expect(dispatched).toEqual([]);
    expect(writes[0]?.patch.knownEpisodeIds).toEqual(["1"]);
    expect(writes[0]?.patch.baselineReady).toBe(true);
  });

  it("notifies only for newly observed episode IDs with deterministic per-user + per-episode IDs", async () => {
    const { db, writes } = harness(
      { contentUrl: "https://example.test/show", title: "My Show", knownEpisodeIds: ["1"], baselineReady: true },
      "series1",
      "user1"
    );
    const notifications: Array<{ uid: string; input: { notificationId: string; link?: string; type?: string } }> = [];
    const result = await scanFollowedSeriesForNewEpisodes(db as any, null, {
      fetchEpisodes: async () => ({
        source: "",
        metadata: null,
        seasons: [],
        episodes: [
          { id: "1", title: "Pilot", epNum: "1" } as any,
          { id: "2", title: "Second", epNum: "2", season: "1" } as any,
          { id: "3", title: "Third", epNum: "3", season: "1" } as any,
          { id: "3", title: "Duplicate" } as any
        ]
      }),
      dispatchNotification: (async (_db: unknown, _messaging: unknown, uid: string, input: { notificationId: string; link?: string; type?: string }) => {
        notifications.push({ uid, input });
        return { created: true };
      }) as any
    });

    expect(result.newEpisodes).toBe(2);
    expect(result.notificationsCreated).toBe(2);
    expect(notifications.map((n) => n.uid)).toEqual(["user1", "user1"]);
    expect(notifications.map((n) => n.input.notificationId)).toEqual([
      newEpisodeNotificationId("series1", "2"),
      newEpisodeNotificationId("series1", "3")
    ]);
    expect(notifications[0]?.input.type).toBe("new_episode");
    expect(notifications[0]?.input.link).toContain("ep=2");
    expect(writes[0]?.patch.knownEpisodeIds).toEqual(["1", "2", "3"]);
  });

  it("preserves known episodes and baseline when upstream scanning fails", async () => {
    const originalKnown = ["1", "2"];
    const { db, writes } = harness(
      { contentUrl: "https://example.test/show", knownEpisodeIds: originalKnown, baselineReady: true },
      "series1",
      "user1"
    );
    const result = await scanFollowedSeriesForNewEpisodes(db as any, null, {
      fetchEpisodes: async () => { throw new Error("provider unavailable"); }
    });

    expect(result.failedSeries).toBe(1);
    expect(result.newEpisodes).toBe(0);
    expect(result.notificationsCreated).toBe(0);
    expect(originalKnown).toEqual(["1", "2"]);
    expect(writes).toHaveLength(1);
    expect(writes[0]?.patch).not.toHaveProperty("knownEpisodeIds");
    expect(writes[0]?.patch).not.toHaveProperty("baselineReady");
    expect(writes[0]?.patch.lastScanError).toBe("EPISODE_SCAN_FAILED");
  });

  it("keeps unsent episodes pending after notification dispatch failures", async () => {
    const { db, writes } = harness({ contentUrl: "https://example.test/show", knownEpisodeIds: ["1"], baselineReady: true });
    const result = await scanFollowedSeriesForNewEpisodes(db as any, null, {
      fetchEpisodes: async () => ({ source: "", metadata: null, seasons: [], episodes: [{ id: "1" } as any, { id: "2" } as any] }),
      dispatchNotification: (async () => { throw new Error("push failed"); }) as any
    });

    expect(result.newEpisodes).toBe(1);
    expect(result.notificationFailures).toBe(1);
    expect(writes[0]?.patch).not.toHaveProperty("knownEpisodeIds");
    expect(writes[0]?.patch.lastScanError).toBe("NOTIFICATION_DISPATCH_FAILED");
  });
});
