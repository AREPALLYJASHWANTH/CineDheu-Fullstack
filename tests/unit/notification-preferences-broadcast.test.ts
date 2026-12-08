import { describe, expect, it } from "vitest";
import { publishBroadcastById } from "@/services/notifications";
import { DEFAULT_NOTIFICATION_PREFERENCES } from "@/lib/notification-preferences";
import { createMockFirestore } from "../helpers/mock-firestore";

describe("admin broadcast notification preferences", () => {
  it("filters recipients per category and channel before in-app + push delivery", async () => {
    const db = createMockFirestore({
      broadcasts: {
        b1: {
          title: "App update",
          message: "A new version is ready.",
          type: "app_update",
          version: "2.0.0",
          channel: "stable",
          downloadUrl: "",
          releaseNotes: "",
          link: "/releases",
          audience: "all_active_users",
          status: "draft"
        }
      },
      users: {
        disabled_user: { accountStatus: "active" },
        inapp_user: { accountStatus: "active" },
        normal_user: { accountStatus: "active" }
      }
    });

    await db.collection("users").doc("disabled_user").collection("preferences").doc("main").set({
      notificationPreferences: { ...DEFAULT_NOTIFICATION_PREFERENCES, app_update: { inApp: false, push: false } }
    });
    await db.collection("users").doc("inapp_user").collection("preferences").doc("main").set({
      notificationPreferences: { ...DEFAULT_NOTIFICATION_PREFERENCES, app_update: { inApp: true, push: false } }
    });

    const result = await publishBroadcastById(db, null, "b1", { uid: "admin1", email: "admin@example.test" }, []);

    expect(Object.keys(db._dump("users/disabled_user/notifications"))).toHaveLength(0);
    expect(Object.keys(db._dump("users/inapp_user/notifications"))).toEqual(["b1"]);
    expect(Object.keys(db._dump("users/normal_user/notifications"))).toEqual(["b1"]);
    expect(result.targetCount).toBe(2);
    expect(result.inboxCount).toBe(2);
  });

  it("allows push-only recipients without creating in-app inbox entries", async () => {
    let pushes = 0;
    const db = createMockFirestore({
      broadcasts: { b1: { title: "Announcement", message: "Hello", type: "announcement", status: "draft", audience: "all_active_users" } },
      users: { push_only: { accountStatus: "active" } }
    });
    await db.collection("users").doc("push_only").collection("preferences").doc("main").set({
      notificationPreferences: { ...DEFAULT_NOTIFICATION_PREFERENCES, announcement: { inApp: false, push: true } }
    });
    await db.collection("users").doc("push_only").collection("devices").doc("web1").set({ token: "registered-token", pushEnabled: true });

    const messaging = {
      sendEachForMulticast: async () => {
        pushes++;
        return { successCount: 1, failureCount: 0, responses: [{ success: true }] };
      }
    };
    const result = await publishBroadcastById(db, messaging as any, "b1", { uid: "admin1", email: "" }, []);
    expect(result.targetCount).toBe(1);
    expect(result.inboxCount).toBe(0);
    expect(Object.keys(db._dump("users/push_only/notifications"))).toHaveLength(0);
    expect(pushes).toBe(1);
  });
});
