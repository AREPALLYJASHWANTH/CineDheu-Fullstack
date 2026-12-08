import { describe, expect, it } from "vitest";
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  normalizeNotificationPreferences,
  notificationCategoryFor,
  notificationChannelEnabled,
  NOTIFICATION_CATEGORIES
} from "@/lib/notification-preferences";

describe("notification preferences", () => {
  it("defaults all categories and channels on for missing or legacy preferences", () => {
    expect(normalizeNotificationPreferences(undefined)).toEqual(DEFAULT_NOTIFICATION_PREFERENCES);
    expect(normalizeNotificationPreferences(null)).toEqual(DEFAULT_NOTIFICATION_PREFERENCES);
    expect(normalizeNotificationPreferences({})).toEqual(DEFAULT_NOTIFICATION_PREFERENCES);
    expect(normalizeNotificationPreferences("bad")).toEqual(DEFAULT_NOTIFICATION_PREFERENCES);
    expect(Object.keys(DEFAULT_NOTIFICATION_PREFERENCES)).toEqual([...NOTIFICATION_CATEGORIES]);
    expect(DEFAULT_NOTIFICATION_PREFERENCES.new_episode).toEqual({ inApp: true, push: true });
  });

  it("preserves explicitly disabled channels while restoring malformed values", () => {
    const normalized = normalizeNotificationPreferences({
      new_episode: { inApp: false, push: false },
      vip: { inApp: false, push: "false" },
      app_update: { inApp: null, push: false }
    });
    expect(normalized.new_episode).toEqual({ inApp: false, push: false });
    expect(normalized.vip).toEqual({ inApp: false, push: true });
    expect(normalized.app_update).toEqual({ inApp: true, push: false });
    expect(normalized.other).toEqual({ inApp: true, push: true });
  });

  it("maps existing broadcast, VIP, and Follow Series types into user-facing categories", () => {
    expect(notificationCategoryFor("app_update")).toBe("app_update");
    expect(notificationCategoryFor("maintenance")).toBe("maintenance");
    expect(notificationCategoryFor("announcement")).toBe("announcement");
    expect(notificationCategoryFor("announcement", "vip_activated")).toBe("vip");
    expect(notificationCategoryFor("vip_benefits_announced")).toBe("vip");
    expect(notificationCategoryFor("vip_activated")).toBe("vip");
    expect(notificationCategoryFor("vip_renewed")).toBe("vip");
    expect(notificationCategoryFor("security_notice")).toBe("security_notice");
    expect(notificationCategoryFor("new_episode")).toBe("new_episode");
    expect(notificationCategoryFor("something_else")).toBe("other");
  });

  it("checks individual channels without mutating saved preferences", () => {
    const preferences = normalizeNotificationPreferences({ vip: { inApp: false, push: true } });
    const snapshot = JSON.stringify(preferences);
    expect(notificationChannelEnabled(preferences, "vip_activated", "inApp")).toBe(false);
    expect(notificationChannelEnabled(preferences, "vip_activated", "push")).toBe(true);
    expect(notificationChannelEnabled(preferences, "new_episode", "inApp")).toBe(true);
    expect(JSON.stringify(preferences)).toBe(snapshot);
  });
});
