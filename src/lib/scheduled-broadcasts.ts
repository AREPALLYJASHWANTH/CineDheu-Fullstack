export interface SchedulableBroadcast {
  id: string;
  status: string;
  scheduledFor: string | null;
}

/**
 * A broadcast is due only when it is still in the scheduled state and has a
 * valid scheduled time at or before now. Cancelled, sent, publishing, and
 * malformed entries are never picked up by the cron publisher.
 */
export function isScheduledBroadcastDue(
  broadcast: Pick<SchedulableBroadcast, "status" | "scheduledFor">,
  nowMs: number
): boolean {
  if (broadcast.status !== "scheduled" || !broadcast.scheduledFor) return false;
  const scheduledMs = Date.parse(broadcast.scheduledFor);
  return Number.isFinite(scheduledMs) && scheduledMs <= nowMs;
}

/**
 * Returns due broadcasts oldest-first so a backlog is drained in schedule order.
 */
export function selectDueScheduledBroadcasts<T extends SchedulableBroadcast>(
  broadcasts: T[],
  nowMs: number
): T[] {
  return broadcasts
    .filter((broadcast) => isScheduledBroadcastDue(broadcast, nowMs))
    .sort((a, b) => Date.parse(a.scheduledFor || "") - Date.parse(b.scheduledFor || ""));
}
