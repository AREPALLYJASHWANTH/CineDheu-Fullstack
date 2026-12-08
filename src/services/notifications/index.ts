import { FieldValue, type Firestore } from "firebase-admin/firestore";
import type { Messaging } from "firebase-admin/messaging";
import type { VipNotificationEvent } from "@/lib/schemas/vip";
import type { BroadcastType } from "@/lib/schemas/admin";
import { normalizeNotificationPreferences, notificationCategoryFor } from "@/lib/notification-preferences";
import { validateAllowedDownloadUrl } from "@/lib/utils";
import { writeAdminAudit } from "@/services/audit";

export interface UserNotificationPayload {
  notificationId: string;
  title: string;
  message: string;
  type: BroadcastType | VipNotificationEvent | "new_episode";
  version?: string;
  channel?: string;
  downloadUrl?: string;
  releaseNotes?: string;
  link?: string;
  broadcastId?: string;
  vipEvent?: VipNotificationEvent;
}

export interface FcmSendMetrics {
  attempted: number;
  accepted: number;
  failed: number;
  invalidTokensRemoved: number;
  /** Distinct from confirmed device receipt: FCM only confirms acceptance by the push gateway. */
  note: string;
}

export async function sendFcmToTokens(
  db: Firestore,
  messaging: Messaging | null,
  tokenRefs: Array<{ token: string; refPath: string }>,
  payload: {
    title: string;
    body: string;
    data: Record<string, string>;
    link?: string;
  }
): Promise<FcmSendMetrics> {
  if (!messaging || !tokenRefs.length) {
    return {
      attempted: 0,
      accepted: 0,
      failed: 0,
      invalidTokensRemoved: 0,
      note: messaging ? "No registered FCM device tokens found." : "FCM messaging client unavailable."
    };
  }

  let accepted = 0;
  let failed = 0;
  let invalidTokensRemoved = 0;

  for (let i = 0; i < tokenRefs.length; i += 500) {
    const chunk = tokenRefs.slice(i, i + 500);
    const response = await messaging.sendEachForMulticast({
      tokens: chunk.map((t) => t.token),
      notification: { title: payload.title, body: payload.body },
      data: payload.data,
      webpush: {
        fcmOptions: { link: payload.link || "/" },
        notification: { icon: "/icons/icon-192.png" }
      }
    });
    accepted += response.successCount;
    failed += response.failureCount;

    const invalidRefs: string[] = [];
    response.responses.forEach((r, idx) => {
      if (!r.success) {
        const code = r.error?.code || "";
        if (
          code.includes("registration-token-not-registered") ||
          code.includes("invalid-argument") ||
          code.includes("invalid-registration-token")
        ) {
          invalidRefs.push(chunk[idx].refPath);
        }
      }
    });

    if (invalidRefs.length) {
      const cleanupBatch = db.batch();
      for (const path of invalidRefs) {
        cleanupBatch.delete(db.doc(path));
      }
      await cleanupBatch.commit().catch(() => {});
      invalidTokensRemoved += invalidRefs.length;
    }
  }

  return {
    attempted: tokenRefs.length,
    accepted,
    failed,
    invalidTokensRemoved,
    note: "acceptedByFcm counts tokens accepted by FCM gateway, not confirmed OS delivery."
  };
}

/**
 * Idempotent single-user notification creation + optional FCM push.
 * Writing to users/{uid}/notifications/{notificationId} ensures duplicate webhook
 * deliveries or retries never create duplicate inbox cards.
 */
export async function dispatchIdempotentUserNotification(
  db: Firestore,
  messaging: Messaging | null,
  uid: string,
  input: UserNotificationPayload
): Promise<{ created: boolean; fcm: FcmSendMetrics; suppressedByPreferences?: boolean }> {
  const userDoc = db.collection("users").doc(uid);
  const notifRef = userDoc.collection("notifications").doc(input.notificationId);
  const dispatchRef = userDoc.collection("notificationDispatches").doc(input.notificationId);
  const preferenceSnap = await userDoc.collection("preferences").doc("main").get().catch(() => null);
  const notificationPreferences = normalizeNotificationPreferences(preferenceSnap?.data()?.notificationPreferences);
  const category = notificationCategoryFor(input.type, input.vipEvent);
  const sendInApp = notificationPreferences[category].inApp;
  const sendPush = notificationPreferences[category].push;

  const noFcm = (note: string): FcmSendMetrics => ({
    attempted: 0,
    accepted: 0,
    failed: 0,
    invalidTokensRemoved: 0,
    note
  });

  if (!sendInApp && !sendPush) {
    return { created: false, fcm: noFcm("Notification disabled by user preferences."), suppressedByPreferences: true };
  }

  let dispatchCreated = false;
  let inAppCreated = false;
  try {
    // One atomic event marker protects in-app + push + in-app-disabled/push-only retries.
    const txResult = await db.runTransaction(async (tx) => {
      const existingDispatch = await tx.get(dispatchRef);
      const existingNotification = await tx.get(notifRef);
      if (existingDispatch.exists || existingNotification.exists) {
        return { dispatchCreated: false, inAppCreated: false, duplicate: true };
      }

      tx.set(dispatchRef, {
        notificationId: input.notificationId,
        type: input.type,
        category,
        inApp: sendInApp,
        push: sendPush,
        createdAt: FieldValue.serverTimestamp()
      });

      if (sendInApp) {
        tx.set(notifRef, {
          title: input.title,
          message: input.message,
          type: input.type,
          version: input.version || "",
          channel: input.channel || "",
          downloadUrl: input.downloadUrl || "",
          releaseNotes: input.releaseNotes || "",
          link: input.link || "",
          broadcastId: input.broadcastId || "",
          vipEvent: input.vipEvent || "",
          read: false,
          createdAt: FieldValue.serverTimestamp()
        });
      }
      return { dispatchCreated: true, inAppCreated: sendInApp, duplicate: false };
    });
    dispatchCreated = txResult.dispatchCreated;
    inAppCreated = txResult.inAppCreated;
  } catch (err) {
    const code = (err as { code?: number | string })?.code;
    const message = err instanceof Error ? err.message : String(err || "");
    if (code === 6 || code === "6" || code === "ALREADY_EXISTS" || message.includes("ALREADY_EXISTS")) dispatchCreated = false;
    else throw err;
  }
  if (!dispatchCreated) {
    return { created: false, fcm: noFcm("Duplicate notification suppressed via deterministic ID.") };
  }

  let fcm: FcmSendMetrics;
  if (sendPush) {
    const devSnap = await userDoc.collection("devices").limit(20).get();
    const tokens = devSnap.docs
      .map((d) => {
        const data = d.data();
        if (data.pushEnabled === false || typeof data.token !== "string" || !data.token) return null;
        return { token: data.token, refPath: d.ref.path };
      })
      .filter((x): x is { token: string; refPath: string } => x !== null);

    fcm = await sendFcmToTokens(db, messaging, tokens, {
      title: input.title,
      body: input.message,
      data: {
        type: String(input.type),
        notificationId: input.notificationId,
        link: input.link || "",
        vipEvent: input.vipEvent || ""
      },
      link: input.link || "/notifications"
    });
  } else {
    fcm = noFcm("Push disabled by user preferences.");
  }

  return { created: inAppCreated, fcm };
}

export async function publishBroadcastById(
  db: Firestore,
  messaging: Messaging | null,
  broadcastId: string,
  actor: { uid: string; email: string },
  allowlist: string[]
) {
  const broadcastRef = db.collection("broadcasts").doc(broadcastId);

  // Atomic publish-lock guard so double-clicks / retries cannot race.
  const broadcastData = await db.runTransaction<Record<string, any>>(async (tx) => {
    const snap = await tx.get(broadcastRef);
    if (!snap.exists) throw new Error("BROADCAST_NOT_FOUND");
    const data = snap.data() || {};
    if (data.status === "publishing") {
      throw new Error("BROADCAST_ALREADY_PUBLISHING");
    }
    if (data.status === "cancelled") {
      throw new Error("BROADCAST_CANCELLED");
    }
    const urlCheck = validateAllowedDownloadUrl(String(data.downloadUrl || ""), allowlist);
    if (!urlCheck.valid) {
      throw new Error(urlCheck.reason || "Invalid download URL.");
    }
    tx.set(
      broadcastRef,
      {
        status: "publishing",
        publishStartedAt: FieldValue.serverTimestamp()
      },
      { merge: true }
    );
    return { ...(data as Record<string, any>), downloadUrl: urlCheck.url };
  });

  let targetCount = 0;
  let inboxCount = 0;
  let fcmAccepted = 0;
  let fcmFailed = 0;
  let invalidTokensRemoved = 0;
  let lastDoc: FirebaseFirestore.QueryDocumentSnapshot | null = null;
  const pageSize = 300;
  const audience = String(broadcastData.audience || "all_active_users");

  try {
    while (true) {
      let query = db
        .collection("users")
        .where("accountStatus", "==", "active")
        .limit(pageSize);
      if (lastDoc) query = query.startAfter(lastDoc);
      const page = await query.get();
      if (page.empty) break;
      lastDoc = page.docs[page.docs.length - 1];

      const batch = db.batch();
      const tokenRefs: Array<{ token: string; refPath: string }> = [];
      let pageInboxCount = 0;
      const broadcastType = String(broadcastData.type || "announcement");
      const category = notificationCategoryFor(broadcastType);

      for (const userDoc of page.docs) {
        const u = userDoc.data();
        const isVip = u.membershipType === "VIP" && u.vipStatus === "active";
        if (audience === "vip_members" && !isVip) continue;
        if (audience === "free_members" && isVip) continue;

        const preferenceSnap = await userDoc.ref.collection("preferences").doc("main").get().catch(() => null);
        const notificationPreferences = normalizeNotificationPreferences(preferenceSnap?.data()?.notificationPreferences);
        const sendInApp = notificationPreferences[category].inApp;
        const sendPush = notificationPreferences[category].push;
        if (!sendInApp && !sendPush) continue;

        targetCount++;
        if (sendInApp) {
          const notifRef = userDoc.ref.collection("notifications").doc(broadcastId);
          // Deterministic document ID == broadcastId prevents duplicate inbox entries on retry.
          batch.set(
            notifRef,
            {
              title: String(broadcastData.title || ""),
              message: String(broadcastData.message || ""),
              type: broadcastType,
              version: String(broadcastData.version || ""),
              channel: String(broadcastData.channel || ""),
              downloadUrl: String(broadcastData.downloadUrl || ""),
              releaseNotes: String(broadcastData.releaseNotes || ""),
              link: String(broadcastData.link || ""),
              broadcastId,
              read: false,
              createdAt: FieldValue.serverTimestamp()
            },
            { merge: true }
          );
          inboxCount++;
          pageInboxCount++;
        }

        if (sendPush) {
          const devicesSnap = await userDoc.ref.collection("devices").limit(20).get();
          for (const dev of devicesSnap.docs) {
            const d = dev.data();
            if (d.pushEnabled !== false && typeof d.token === "string" && d.token) {
              tokenRefs.push({ token: d.token, refPath: dev.ref.path });
            }
          }
        }
      }

      if (pageInboxCount > 0) {
        await batch.commit();
      }

      if (tokenRefs.length) {
        const fcmRes = await sendFcmToTokens(db, messaging, tokenRefs, {
          title: String(broadcastData.title || ""),
          body: String(broadcastData.message || ""),
          data: {
            type: String(broadcastData.type || "announcement"),
            broadcastId,
            downloadUrl: String(broadcastData.downloadUrl || ""),
            version: String(broadcastData.version || "")
          },
          link: String(broadcastData.downloadUrl || broadcastData.link || "/notifications")
        });
        fcmAccepted += fcmRes.accepted;
        fcmFailed += fcmRes.failed;
        invalidTokensRemoved += fcmRes.invalidTokensRemoved;
      }

      if (page.size < pageSize) break;
    }

    const finalStatus = fcmFailed > 0 && fcmAccepted === 0 && targetCount > 0 ? "partial" : "sent";
    await broadcastRef.set(
      {
        status: finalStatus,
        targetCount,
        inboxCount,
        fcmAccepted,
        fcmFailed,
        invalidTokensRemoved,
        publishedAt: FieldValue.serverTimestamp(),
        publishedBy: actor.uid
      },
      { merge: true }
    );

    await writeAdminAudit(db, {
      actorUid: actor.uid,
      actorEmail: actor.email,
      action: "broadcast.publish",
      entity: broadcastId,
      after: { targetCount, inboxCount, fcmAccepted, fcmFailed, finalStatus }
    });

    return {
      ok: true,
      broadcastId,
      status: finalStatus,
      targetCount,
      inboxCount,
      fcmAccepted,
      fcmFailed,
      invalidTokensRemoved
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Broadcast failed.";
    await broadcastRef
      .set(
        {
          status: "failed",
          targetCount,
          inboxCount,
          fcmAccepted,
          fcmFailed,
          error: msg
        },
        { merge: true }
      )
      .catch(() => {});
    await writeAdminAudit(db, {
      actorUid: actor.uid,
      actorEmail: actor.email,
      action: "broadcast.failed",
      entity: broadcastId,
      after: { error: msg }
    }).catch(() => {});
    throw err;
  }
}
