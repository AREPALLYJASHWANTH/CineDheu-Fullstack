import { FieldValue, type Firestore, type QueryDocumentSnapshot } from "firebase-admin/firestore";
import type { Messaging } from "firebase-admin/messaging";
import { fetchEpisodesCatalogue } from "@/lib/api/catalogue";
import {
  episodeNotificationLabel,
  extractEpisodes,
  findNewEpisodes,
  newEpisodeLink,
  newEpisodeNotificationId,
  normalizeKnownEpisodeIds
} from "@/lib/followed-series";
import type { EpisodesResponse } from "@/lib/schemas/catalogue";
import { dispatchIdempotentUserNotification } from "@/services/notifications";

export interface FollowedSeriesScanResult {
  checkedFollows: number;
  checkedSeries: number;
  failedSeries: number;
  newEpisodes: number;
  notificationsCreated: number;
  notificationFailures: number;
  baselinesCreated: number;
}

export type FollowedSeriesScanOptions = {
  maxFollows?: number;
  fetchEpisodes?: (contentUrl: string) => Promise<EpisodesResponse>;
  dispatchNotification?: typeof dispatchIdempotentUserNotification;
};

async function defaultFetchEpisodes(contentUrl: string): Promise<EpisodesResponse> {
  const result = await fetchEpisodesCatalogue(contentUrl, null, false);
  return result.data;
}

function safeDispatchError(): string {
  return "EPISODE_SCAN_FAILED";
}

export async function scanFollowedSeriesForNewEpisodes(
  db: Firestore,
  messaging: Messaging | null,
  options: FollowedSeriesScanOptions = {}
): Promise<FollowedSeriesScanResult> {
  const maxFollows = Math.max(1, Math.min(options.maxFollows ?? 500, 2000));
  const fetchEpisodes = options.fetchEpisodes || defaultFetchEpisodes;
  const dispatchNotification = options.dispatchNotification || dispatchIdempotentUserNotification;
  const snap = await db.collectionGroup("followedSeries").limit(maxFollows).get();

  const result: FollowedSeriesScanResult = {
    checkedFollows: snap.size,
    checkedSeries: 0,
    failedSeries: 0,
    newEpisodes: 0,
    notificationsCreated: 0,
    notificationFailures: 0,
    baselinesCreated: 0
  };

  for (const doc of snap.docs) {
    await scanFollowedSeriesDocument(doc, db, messaging, fetchEpisodes, dispatchNotification, result);
  }
  return result;
}

async function scanFollowedSeriesDocument(
  doc: QueryDocumentSnapshot,
  db: Firestore,
  messaging: Messaging | null,
  fetchEpisodes: (contentUrl: string) => Promise<EpisodesResponse>,
  dispatchNotification: typeof dispatchIdempotentUserNotification,
  result: FollowedSeriesScanResult
): Promise<void> {
  const data = doc.data();
  const contentUrl = typeof data.contentUrl === "string" ? data.contentUrl.trim() : "";
  const uid = doc.ref.parent.parent?.id || "";
  if (!contentUrl || !uid) {
    result.failedSeries++;
    return;
  }

  let currentEpisodes: ReturnType<typeof extractEpisodes>;
  try {
    currentEpisodes = extractEpisodes(await fetchEpisodes(contentUrl));
  } catch {
    result.failedSeries++;
    // Preserve knownEpisodeIds and baselineReady. Failed scans never create new alerts or erase history.
    await doc.ref
      .set(
        { lastScanAttemptAt: FieldValue.serverTimestamp(), lastScanError: safeDispatchError() },
        { merge: true }
      )
      .catch(() => {});
    return;
  }

  result.checkedSeries++;
  const currentEpisodeIds = currentEpisodes.map((episode) => episode.id);
  const knownEpisodeIds = normalizeKnownEpisodeIds(data.knownEpisodeIds);
  const baselineReady = data.baselineReady === true;
  const title = typeof data.title === "string" && data.title.trim() ? data.title.trim() : "Followed series";
  const seriesId = doc.id;

  if (!baselineReady) {
    result.baselinesCreated++;
    await doc.ref.set(
      {
        knownEpisodeIds: currentEpisodeIds,
        baselineReady: true,
        lastCheckedAt: FieldValue.serverTimestamp(),
        lastScanAttemptAt: FieldValue.serverTimestamp(),
        lastScanError: ""
      },
      { merge: true }
    );
    return;
  }

  const newEpisodes = findNewEpisodes(knownEpisodeIds, currentEpisodes);
  result.newEpisodes += newEpisodes.length;
  let notificationFailures = 0;

  for (const episode of newEpisodes) {
    const notificationId = newEpisodeNotificationId(seriesId, episode.id);
    const message = `${episodeNotificationLabel(episode)}${episode.title ? ` — ${episode.title}` : ""}`;
    try {
      const dispatchResult = await dispatchNotification(db, messaging, uid, {
        notificationId,
        title: `${title} · New Episode`,
        message: message || "A new episode is available.",
        type: "new_episode",
        link: newEpisodeLink(contentUrl, title, episode)
      });
      if (dispatchResult.created) result.notificationsCreated++;
    } catch {
      notificationFailures++;
      result.notificationFailures++;
    }
  }

  await doc.ref.set(
    {
      // Keep unsent episodes pending for a later retry; already-created notifications are protected by deterministic IDs.
      ...(notificationFailures === 0 ? { knownEpisodeIds: currentEpisodeIds } : {}),
      lastCheckedAt: FieldValue.serverTimestamp(),
      lastScanAttemptAt: FieldValue.serverTimestamp(),
      lastScanError: notificationFailures ? "NOTIFICATION_DISPATCH_FAILED" : ""
    },
    { merge: true }
  );
}
