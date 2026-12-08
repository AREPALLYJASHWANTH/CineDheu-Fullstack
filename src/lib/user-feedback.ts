import { sanitizePlainText, toIsoStringSafe } from "@/lib/utils";

export type UserFeedbackStatus = "pending" | "in_progress" | "resolved" | "rejected";

export interface UserTitleRequestSummary {
  id: string;
  title: string;
  mediaType: string;
  language: string;
  notes: string;
  status: UserFeedbackStatus;
  adminNote: string;
  createdAt: string | null;
}

export interface UserStreamReportSummary {
  id: string;
  title: string;
  contentUrl: string;
  episodeId: string;
  server: string;
  reason: string;
  status: UserFeedbackStatus;
  adminNote: string;
  createdAt: string | null;
}

export function normalizeFeedbackStatus(value: unknown): UserFeedbackStatus {
  return value === "in_progress" || value === "resolved" || value === "rejected" ? value : "pending";
}

/**
 * Normalizes a `contentRequests/{id}` document for the submitter's own
 * history. Internal fields (uid, email, audit metadata) stay server-side.
 */
export function serializeUserTitleRequest(id: string, data: Record<string, unknown>): UserTitleRequestSummary {
  return {
    id,
    title: sanitizePlainText(typeof data.title === "string" ? data.title : "", 160),
    mediaType: typeof data.mediaType === "string" ? data.mediaType : "movie",
    language: sanitizePlainText(typeof data.language === "string" ? data.language : "", 60),
    notes: sanitizePlainText(typeof data.notes === "string" ? data.notes : "", 500),
    status: normalizeFeedbackStatus(data.status),
    adminNote: sanitizePlainText(typeof data.adminNote === "string" ? data.adminNote : "", 400),
    createdAt: toIsoStringSafe(data.createdAt)
  };
}

/** Normalizes a `streamReports/{id}` document for the submitter's own history. */
export function serializeUserStreamReport(id: string, data: Record<string, unknown>): UserStreamReportSummary {
  return {
    id,
    title: sanitizePlainText(typeof data.title === "string" ? data.title : "", 200),
    contentUrl: typeof data.contentUrl === "string" ? data.contentUrl : "",
    episodeId: sanitizePlainText(typeof data.episodeId === "string" ? data.episodeId : "", 60),
    server: sanitizePlainText(typeof data.server === "string" ? data.server : "", 120),
    reason: sanitizePlainText(typeof data.reason === "string" ? data.reason : "", 300),
    status: normalizeFeedbackStatus(data.status),
    adminNote: sanitizePlainText(typeof data.adminNote === "string" ? data.adminNote : "", 400),
    createdAt: toIsoStringSafe(data.createdAt)
  };
}

/** Newest submissions first, with entries lacking a usable timestamp last. */
export function sortFeedbackNewest<T extends { createdAt: string | null }>(items: T[]): T[] {
  return [...items].sort(
    (a, b) => (Date.parse(b.createdAt || "") || 0) - (Date.parse(a.createdAt || "") || 0)
  );
}
