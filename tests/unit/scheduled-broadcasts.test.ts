import { beforeEach, describe, expect, it, vi } from "vitest";

const { publishMock } = vi.hoisted(() => ({ publishMock: vi.fn() }));

vi.mock("@/services/notifications", () => ({
  publishBroadcastById: (...args: unknown[]) => publishMock(...args)
}));

vi.mock("@/services/maintenance", () => ({
  getPublicAppConfig: async () => ({ allowedDownloadHosts: ["example.com"] })
}));

import { isScheduledBroadcastDue, selectDueScheduledBroadcasts } from "@/lib/scheduled-broadcasts";
import { publishDueScheduledBroadcasts } from "@/services/notifications/scheduled-broadcasts";

const NOW = Date.parse("2026-12-08T10:00:00.000Z");

describe("scheduled broadcast due selection", () => {
  it("treats only future-or-now scheduled entries as due", () => {
    expect(isScheduledBroadcastDue({ status: "scheduled", scheduledFor: "2026-12-08T09:59:59.000Z" }, NOW)).toBe(true);
    expect(isScheduledBroadcastDue({ status: "scheduled", scheduledFor: "2026-12-08T10:00:00.000Z" }, NOW)).toBe(true);
    expect(isScheduledBroadcastDue({ status: "scheduled", scheduledFor: "2026-12-08T10:00:01.000Z" }, NOW)).toBe(false);
    expect(isScheduledBroadcastDue({ status: "draft", scheduledFor: "2026-12-08T09:00:00.000Z" }, NOW)).toBe(false);
    expect(isScheduledBroadcastDue({ status: "sent", scheduledFor: "2026-12-08T09:00:00.000Z" }, NOW)).toBe(false);
    expect(isScheduledBroadcastDue({ status: "scheduled", scheduledFor: null }, NOW)).toBe(false);
    expect(isScheduledBroadcastDue({ status: "scheduled", scheduledFor: "not-a-date" }, NOW)).toBe(false);
  });

  it("returns due broadcasts oldest-first and ignores future entries", () => {
    const due = selectDueScheduledBroadcasts(
      [
        { id: "later", status: "scheduled", scheduledFor: "2026-12-08T09:50:00.000Z" },
        { id: "future", status: "scheduled", scheduledFor: "2026-12-08T11:00:00.000Z" },
        { id: "older", status: "scheduled", scheduledFor: "2026-12-08T09:00:00.000Z" },
        { id: "cancelled", status: "cancelled", scheduledFor: "2026-12-08T09:10:00.000Z" }
      ],
      NOW
    );

    expect(due.map((item) => item.id)).toEqual(["older", "later"]);
  });
});

function fakeDb(rows: Array<Record<string, unknown>>) {
  const writes: Array<{ id: string; data: Record<string, unknown> }> = [];
  const db = {
    collection: () => ({
      where: () => ({
        limit: () => ({
          get: async () => ({
            docs: rows.map((row) => ({
              id: String(row.id),
              data: () => row
            }))
          })
        })
      }),
      doc: (id: string) => ({
        get: async () => {
          const row = rows.find((item) => item.id === id);
          return { exists: Boolean(row), data: () => row };
        },
        set: async (data: Record<string, unknown>) => {
          writes.push({ id, data });
        }
      })
    })
  } as any;
  return { db, writes };
}

describe("publishDueScheduledBroadcasts", () => {
  beforeEach(() => {
    publishMock.mockReset();
    publishMock.mockResolvedValue({
      targetCount: 10,
      inboxCount: 9,
      fcmAccepted: 8,
      fcmFailed: 0
    });
  });

  it("publishes the five oldest due broadcasts and leaves the rest queued", async () => {
    const rows = [
      { id: "b1", title: "One", status: "scheduled", scheduledFor: "2026-12-08T08:05:00.000Z" },
      { id: "b2", title: "Two", status: "scheduled", scheduledFor: "2026-12-08T08:04:00.000Z" },
      { id: "b3", title: "Three", status: "scheduled", scheduledFor: "2026-12-08T08:03:00.000Z" },
      { id: "b4", title: "Four", status: "scheduled", scheduledFor: "2026-12-08T08:02:00.000Z" },
      { id: "b5", title: "Five", status: "scheduled", scheduledFor: "2026-12-08T08:01:00.000Z" },
      { id: "b6", title: "Six", status: "scheduled", scheduledFor: "2026-12-08T08:00:00.000Z" },
      { id: "future", title: "Future", status: "scheduled", scheduledFor: "2026-12-08T12:00:00.000Z" }
    ];

    const { db } = fakeDb(rows);

    const summary = await publishDueScheduledBroadcasts(db, null, NOW);

    expect(summary).toMatchObject({ checked: 5, published: 5, failed: 0 });
    expect(publishMock).toHaveBeenCalledTimes(5);
    expect(publishMock.mock.calls.map((call) => call[2])).toEqual(["b6", "b5", "b4", "b3", "b2"]);
    expect(publishMock.mock.calls[0]?.[3]).toEqual({
      uid: "system_scheduled_broadcast",
      email: "system@novafilm.local"
    });
  });

  it("continues with later due broadcasts when one publish fails", async () => {
    publishMock.mockImplementation(async (...args: unknown[]) => {
      if (args[2] === "b1") throw new Error("Download host is not allowlisted.");
      return { targetCount: 1, inboxCount: 1, fcmAccepted: 1, fcmFailed: 0 };
    });

    const { db, writes } = fakeDb([
      { id: "b1", title: "Fails", status: "scheduled", scheduledFor: "2026-12-08T09:00:00.000Z" },
      { id: "b2", title: "Succeeds", status: "scheduled", scheduledFor: "2026-12-08T09:30:00.000Z" }
    ]);

    const summary = await publishDueScheduledBroadcasts(db, null, NOW);

    expect(summary).toMatchObject({ checked: 2, published: 1, failed: 1 });
    expect(summary.results[0]).toMatchObject({
      id: "b1",
      status: "failed",
      error: "Download host is not allowlisted."
    });
    expect(summary.results[1]).toMatchObject({ id: "b2", status: "published", targetCount: 1 });
    expect(writes).toHaveLength(1);
    expect(writes[0]).toMatchObject({
      id: "b1",
      data: { status: "failed", error: "Download host is not allowlisted." }
    });
  });

  it("does nothing when no scheduled broadcast is due", async () => {
    const { db } = fakeDb([
      { id: "future", title: "Future", status: "scheduled", scheduledFor: "2026-12-09T00:00:00.000Z" }
    ]);

    const summary = await publishDueScheduledBroadcasts(db, null, NOW);

    expect(summary).toEqual({ checked: 0, published: 0, failed: 0, results: [] });
    expect(publishMock).not.toHaveBeenCalled();
  });
});
