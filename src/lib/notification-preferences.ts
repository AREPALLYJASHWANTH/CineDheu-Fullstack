export const NOTIFICATION_CATEGORIES = [
  "app_update",
  "maintenance",
  "announcement",
  "security_notice",
  "vip",
  "new_episode",
  "other"
] as const;

export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];
export type NotificationChannel = "inApp" | "push";
export type NotificationCategoryPreferences = { inApp: boolean; push: boolean };
export type NotificationPreferences = Record<NotificationCategory, NotificationCategoryPreferences>;

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = Object.fromEntries(
  NOTIFICATION_CATEGORIES.map((category) => [category, { inApp: true, push: true }])
) as NotificationPreferences;

export const NOTIFICATION_CATEGORY_LABELS: Record<NotificationCategory, { label: string; description: string }> = {
  app_update: { label: "App Updates", description: "Releases, updates, and what’s new." },
  maintenance: { label: "Maintenance", description: "Maintenance windows and service notices." },
  announcement: { label: "Announcements", description: "General product announcements." },
  security_notice: { label: "Security Notices", description: "Security and account safety information." },
  vip: { label: "VIP", description: "VIP activation, renewal, expiry, billing, and benefits." },
  new_episode: { label: "New Episodes", description: "Followed series with newly observed episodes." },
  other: { label: "Other", description: "Additional account and system notifications." }
};

function boolOrDefault(value: unknown, fallback = true): boolean {
  return typeof value === "boolean" ? value : fallback;
}

export function normalizeNotificationPreferences(value: unknown): NotificationPreferences {
  const source = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  const output = {} as NotificationPreferences;
  for (const category of NOTIFICATION_CATEGORIES) {
    const categoryValue = source[category];
    const categoryPrefs = categoryValue && typeof categoryValue === "object" ? (categoryValue as Record<string, unknown>) : {};
    output[category] = {
      inApp: boolOrDefault(categoryPrefs.inApp, DEFAULT_NOTIFICATION_PREFERENCES[category].inApp),
      push: boolOrDefault(categoryPrefs.push, DEFAULT_NOTIFICATION_PREFERENCES[category].push)
    };
  }
  return output;
}

export function notificationCategoryFor(type: unknown, vipEvent?: unknown): NotificationCategory {
  const value = typeof type === "string" ? type.trim().toLowerCase() : "";
  const vip = typeof vipEvent === "string" ? vipEvent.trim().toLowerCase() : "";
  if (value === "app_update") return "app_update";
  if (value === "maintenance") return "maintenance";
  if (value === "announcement") return vip.startsWith("vip") ? "vip" : "announcement";
  if (value === "security_notice") return "security_notice";
  if (value === "vip_benefits_announced") return "vip";
  if (value === "new_episode") return "new_episode";
  if (vip.startsWith("vip")) return "vip";
  if (value.startsWith("vip")) return "vip";
  return value ? "other" : vip.startsWith("vip") ? "vip" : "other";
}

export function notificationChannelEnabled(
  preferences: unknown,
  type: unknown,
  channel: NotificationChannel,
  vipEvent?: unknown
): boolean {
  const normalized = normalizeNotificationPreferences(preferences);
  const category = notificationCategoryFor(type, vipEvent);
  return normalized[category][channel];
}
