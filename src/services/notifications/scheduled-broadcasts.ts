import type { Firestore } from "firebase-admin/firestore";
import { FieldValue } from "firebase-admin/firestore";
import type { Messaging } from "firebase-admin/messaging";
import { selectDueScheduledBroadcasts, type SchedulableBroadcast } from "@/lib/scheduled-broadcasts";
import { toIsoStringSafe } from "@/lib/utils";
import { getPublicAppConfig } from "@/services/maintenance";
import { publishBroadcastById } from "@/services/notifications";

export interface ScheduledBroadcastPublishResult {
  id: string;
  title: string;
  status: "published" | "failed";
  targetCount?: number;
  inboxCount?: number;
  fcmAccepted?: number;
  fcmFailed?: number;
  error?: string;
}

export interface ScheduledBroadcastPublishSummary {
  checked: number;
  published: number;
  failed: number;
  results: ScheduledBroadcastPublishResult[];
}

export const SCHEDULED_BROADCAST_SYSTEM_ACTOR = {
  uid: "system_scheduled_broadcast",
  email: "system@novafilm.local"
} as const;

/**
 * Publishes scheduled broadcasts whose time has arrived.
 *
 * The query only filters by status so deployments do not need a new composite
 * index for `status + scheduledFor`. Due entries are selected and ordered in
 * memory. Each publish is locked and recorded by publishBroadcastById, so a
 * duplicate cron invocation cannot fan out the same broadcast twice.
 */
export async function publishDueScheduledBroadcasts(
  db: Firestore,
  messaging: Messaging | null,
  nowMs = Date.now()
): Promise<ScheduledBroadcastPublishSummary> {
  const snap = await db.collection("broadcasts").where("status", "==", "scheduled").limit(200).get();

  const candidates: Array<SchedulableBroadcast & { title: string }> = snap.docs.map((doc) => {
    const data = doc.data() || {};
    return {
      id: doc.id,
      status: String(data.status || "scheduled"),
      scheduledFor: toIsoStringSafe(data.scheduledFor),
      title: String(data.title || "")
    };
  });

  // Keep a single cron invocation bounded; the remaining backlog is picked up
  // by the next run in schedule order.
  const due = selectDueScheduledBroadcasts(candidates, nowMs).slice(0, 5);
  if (!due.length) {
    return { checked: 0, published: 0, failed: 0, results: [] };
  }

  const cfg = await getPublicAppConfig();
  const results: ScheduledBroadcastPublishResult[] = [];

  for (const broadcast of due) {
    try {
      const published = await publishBroadcastById(
        db,
        messaging,
        broadcast.id,
        { uid: SCHEDULED_BROADCAST_SYSTEM_ACTOR.uid, email: SCHEDULED_BROADCAST_SYSTEM_ACTOR.email },
        cfg.allowedDownloadHosts
      );
      results.push({
        id: broadcast.id,
        title: broadcast.title,
        status: "published",
        targetCount: published.targetCount,
        inboxCount: published.inboxCount,
        fcmAccepted: published.fcmAccepted,
        fcmFailed: published.fcmFailed
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Scheduled broadcast failed.";
      // publishBroadcastById records its own `failed` state after taking the
      // publish lock. Validation/lock failures happen before that, so mark a
      // still-scheduled entry as failed instead of retrying it forever. The
      // status check protects `publishing`, `sent`, `cancelled`, and missing docs.
      const ref = db.collection("broadcasts").doc(broadcast.id);
      const current = await ref.get().catch(() => null);
      if (current?.exists && current.data()?.status === "scheduled") {
        await ref
          .set(
            { status: "failed", error: message, updatedAt: FieldValue.serverTimestamp() },
            { merge: true }
          )
          .catch(() => {});
      }
      // Keep processing the rest of the due queue.
      results.push({
        id: broadcast.id,
        title: broadcast.title,
        status: "failed",
        error: message
      });
    }
  }

  return {
    checked: due.length,
    published: results.filter((r) => r.status === "published").length,
    failed: results.filter((r) => r.status === "failed").length,
    results
  };
}
