import { describe, expect, it } from "vitest";
import { dispatchIdempotentUserNotification } from "@/services/notifications";
import { createMockFirestore } from "../helpers/mock-firestore";

const input = {
  notificationId: "new_episode_series1_ep1",
  title: "My Show · New Episode",
  message: "Episode 1 — Pilot",
  type: "new_episode" as const,
  link: "/watch?url=x&ep=1"
};

describe("idempotent user notification dispatch", () => {
  it("creates an in-app notification once for a deterministic per-user ID", async () => {
    const db = createMockFirestore({ users: { u1: {} } });
    const first = await dispatchIdempotentUserNotification(db, null, "u1", input);
    const duplicate = await dispatchIdempotentUserNotification(db, null, "u1", input);

    expect(first.created).toBe(true);
    expect(duplicate.created).toBe(false);
    expect(Object.keys(db._dump("users/u1/notifications"))).toEqual([input.notificationId]);
    const notification = db._dump("users/u1/notifications")[input.notificationId];
    expect(notification.type).toBe("new_episode");
    expect(notification.read).toBe(false);
    expect(notification.link).toBe(input.link);
  });

  it("scopes identical notification IDs independently per user", async () => {
    const db = createMockFirestore({ users: { u1: {}, u2: {} } });
    await dispatchIdempotentUserNotification(db, null, "u1", input);
    const secondUser = await dispatchIdempotentUserNotification(db, null, "u2", input);
    expect(secondUser.created).toBe(true);
    expect(Object.keys(db._dump("users/u1/notifications"))).toHaveLength(1);
    expect(Object.keys(db._dump("users/u2/notifications"))).toHaveLength(1);
  });
});
