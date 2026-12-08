import { describe, expect, it } from "vitest";
import { dispatchIdempotentUserNotification } from "@/services/notifications";
import { DEFAULT_NOTIFICATION_PREFERENCES, type NotificationCategory, type NotificationChannel } from "@/lib/notification-preferences";
import { createMockFirestore } from "../helpers/mock-firestore";

function prefs(category: NotificationCategory, channel: NotificationChannel, enabled: boolean) {
  return {
    ...DEFAULT_NOTIFICATION_PREFERENCES,
    [category]: { ...DEFAULT_NOTIFICATION_PREFERENCES[category], [channel]: enabled }
  };
}

function fcmHarness() {
  let sends = 0;
  const messaging = {
    sendEachForMulticast: async () => {
      sends++;
      return { successCount: 1, failureCount: 0, responses: [{ success: true }] };
    }
  };
  return { messaging, sends: () => sends };
}

async function seededDb(notificationPreferences: unknown) {
  const db = createMockFirestore({ users: { u1: {} } });
  const userDoc = db.collection("users").doc("u1");
  await userDoc.collection("preferences").doc("main").set({ notificationPreferences });
  await userDoc.collection("devices").doc("web1").set({ token: "registered-token", pushEnabled: true });
  return db;
}

const input = {
  notificationId: "new_episode_series1_ep1",
  title: "My Show · New Episode",
  message: "Episode 1",
  type: "new_episode" as const,
  link: "/watch?ep=1"
};

describe("server-side notification preference enforcement", () => {
  it("suppresses all delivery when both channels are disabled", async () => {
    const db = await seededDb({ ...DEFAULT_NOTIFICATION_PREFERENCES, new_episode: { inApp: false, push: false } });
    const fcm = fcmHarness();
    const result = await dispatchIdempotentUserNotification(db, fcm.messaging as any, "u1", input);
    expect(result.created).toBe(false);
    expect(result.suppressedByPreferences).toBe(true);
    expect(Object.keys(db._dump("users/u1/notifications"))).toHaveLength(0);
    expect(Object.keys(db._dump("users/u1/notificationDispatches"))).toHaveLength(0);
    expect(fcm.sends()).toBe(0);
  });

  it("allows in-app only when push is disabled", async () => {
    const db = await seededDb(prefs("new_episode", "push", false));
    const fcm = fcmHarness();
    const result = await dispatchIdempotentUserNotification(db, fcm.messaging as any, "u1", input);
    expect(result.created).toBe(true);
    expect(Object.keys(db._dump("users/u1/notifications"))).toEqual([input.notificationId]);
    expect(result.fcm.note).toContain("Push disabled");
    expect(fcm.sends()).toBe(0);
  });

  it("allows push only when in-app is disabled, with duplicate-safe retries", async () => {
    const db = await seededDb(prefs("new_episode", "inApp", false));
    const fcm = fcmHarness();
    const first = await dispatchIdempotentUserNotification(db, fcm.messaging as any, "u1", input);
    const retry = await dispatchIdempotentUserNotification(db, fcm.messaging as any, "u1", input);
    expect(first.created).toBe(false); // No in-app record was created.
    expect(first.fcm.accepted).toBe(1);
    expect(retry.created).toBe(false);
    expect(retry.fcm.note).toContain("Duplicate");
    expect(Object.keys(db._dump("users/u1/notifications"))).toHaveLength(0);
    expect(Object.keys(db._dump("users/u1/notificationDispatches"))).toEqual([input.notificationId]);
    expect(fcm.sends()).toBe(1);
  });

  it("checks only the preference category relevant to each notification", async () => {
    const db = await seededDb({ ...DEFAULT_NOTIFICATION_PREFERENCES, vip: { inApp: false, push: false } });
    const result = await dispatchIdempotentUserNotification(db, null, "u1", {
      ...input,
      notificationId: "vip_event",
      type: "announcement",
      vipEvent: "vip_activated"
    });
    expect(result.suppressedByPreferences).toBe(true);
    // Same event shape in another category is independent.
    const independent = await dispatchIdempotentUserNotification(db, null, "u1", { ...input, notificationId: "episode_event" });
    expect(independent.created).toBe(true);
  });

  it("treats missing legacy preferences as all-enabled", async () => {
    const db = await seededDb(undefined);
    const result = await dispatchIdempotentUserNotification(db, null, "u1", input);
    expect(result.created).toBe(true);
  });
});
