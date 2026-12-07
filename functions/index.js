/*
 * CineDheu Firebase Cloud Functions v2
 *
 * Provides trusted server-side workflows for Firebase deployments:
 * - setUserRole (admin-only custom claim changes + token revocation + audit)
 * - publishBroadcast (batched inbox fan-out + FCM push + invalid-token cleanup)
 * - appStatus (public minimal maintenance status endpoint)
 * - aggregateReviewVerdict (Firestore trigger recalculating reviewSummaries/{mediaId})
 * - expireVipMemberships (scheduled hourly expiry sweep + 3-day expiring-soon reminders)
 * - vipPaymentWebhook (Stripe / SSLCommerz / bKash verified webhook endpoint)
 */
const crypto = require("node:crypto");
const { onCall, onRequest, HttpsError } = require("firebase-functions/v2/https");
const { onDocumentWritten } = require("firebase-functions/v2/firestore");
const { onSchedule } = require("firebase-functions/v2/scheduler");
const { initializeApp } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");
const { getMessaging } = require("firebase-admin/messaging");
const { z } = require("zod");

const app = initializeApp();
const auth = getAuth(app);
const DATABASE_ID = process.env.FIREBASE_DATABASE_ID || "ai-studio-android-streamfl-4b50c6b6-ffa4-45e7-9a34-e79b01156684";
const db = DATABASE_ID && DATABASE_ID !== "(default)" ? getFirestore(app, DATABASE_ID) : getFirestore(app);
const messaging = getMessaging(app);

const REGION = "us-central1";
const DAY_MS = 86_400_000;
const DEFAULT_DOWNLOAD_HOSTS = (process.env.ALLOWED_DOWNLOAD_HOSTS || "")
  .split(",")
  .map((h) => h.trim())
  .filter(Boolean);

const FALLBACK_HOSTS = DEFAULT_DOWNLOAD_HOSTS.length
  ? DEFAULT_DOWNLOAD_HOSTS
  : ["github.com", "objects.githubusercontent.com", "movielinkbd.com", "movielinkbdcdn1.workers.dev"];

function isAdmin(request) {
  return Boolean(
    request.auth &&
      (request.auth.token.admin === true || request.auth.token.role === "admin")
  );
}

function requireAdmin(request) {
  if (!request.auth) throw new HttpsError("unauthenticated", "Sign in required.");
  if (!isAdmin(request)) throw new HttpsError("permission-denied", "Admin access required.");
}

async function audit(collection, actor, action, entity, before, after, targetUid = "") {
  await db.collection(collection).add({
    actorUid: actor.uid || "system",
    actorEmail: actor.email || "",
    targetUid,
    action,
    entity,
    before: before || null,
    after: after || null,
    createdAt: FieldValue.serverTimestamp()
  });
}

async function allowedDownloadHosts() {
  try {
    const snap = await db.doc("appConfig/public").get();
    const hosts = snap.exists ? snap.data().allowedDownloadHosts : null;
    if (Array.isArray(hosts) && hosts.length) return hosts;
  } catch {
    // use fallback
  }
  return FALLBACK_HOSTS;
}

function validateDownloadUrl(value, hosts) {
  if (!value) return "";
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new HttpsError("invalid-argument", "Download URL is not valid.");
  }
  if (url.protocol !== "https:") {
    throw new HttpsError("invalid-argument", "Download URL must use HTTPS.");
  }
  const host = url.hostname.toLowerCase();
  const allowed = hosts.some((h) => host === h.toLowerCase() || host.endsWith(`.${h.toLowerCase()}`));
  if (!allowed) {
    throw new HttpsError("invalid-argument", `Download host ${url.hostname} is not allowlisted.`);
  }
  return url.toString();
}

/* ------------------------------------------------------------------
   1. Set User Role (Admin only, prevents self-demotion)
   ------------------------------------------------------------------ */
const setUserRoleSchema = z.object({
  uid: z.string().min(1).max(128),
  role: z.enum(["user", "admin"])
});

exports.setUserRole = onCall({ region: REGION }, async (request) => {
  requireAdmin(request);
  const parsed = setUserRoleSchema.safeParse(request.data);
  if (!parsed.success) throw new HttpsError("invalid-argument", "Invalid role request.");
  const { uid, role } = parsed.data;
  if (uid === request.auth.uid && role !== "admin") {
    throw new HttpsError("failed-precondition", "You cannot remove your own admin access.");
  }
  const before = await auth.getUser(uid);
  const existing = before.customClaims || {};
  const claims = { ...existing, admin: role === "admin", role };
  await auth.setCustomUserClaims(uid, claims);
  await auth.revokeRefreshTokens(uid);
  await db.collection("users").doc(uid).set({ role, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  await audit(
    "adminAudit",
    { uid: request.auth.uid, email: request.auth.token.email || "" },
    "user.roleClaim",
    uid,
    { role: existing.role || "user" },
    { role }
  );
  return { ok: true, uid, role };
});

/* ------------------------------------------------------------------
   2. Publish Broadcast (In-app inbox + batched FCM + token cleanup)
   ------------------------------------------------------------------ */
const broadcastSchema = z.object({
  title: z.string().trim().min(3).max(120),
  message: z.string().trim().min(3).max(2000),
  type: z.enum(["app_update", "maintenance", "announcement", "security_notice", "vip_benefits_announced"]),
  version: z.string().trim().max(40).optional().default(""),
  channel: z.enum(["", "stable", "beta"]).optional().default(""),
  downloadUrl: z.string().trim().max(2000).optional().default(""),
  releaseNotes: z.string().trim().max(2000).optional().default(""),
  link: z.string().trim().max(500).optional().default(""),
  audience: z.enum(["all_active_users", "vip_members", "free_members"]).optional().default("all_active_users")
});

exports.publishBroadcast = onCall({ region: REGION, timeoutSeconds: 540, memory: "512MiB" }, async (request) => {
  requireAdmin(request);
  const parsed = broadcastSchema.safeParse(request.data);
  if (!parsed.success) throw new HttpsError("invalid-argument", "Invalid broadcast payload.");
  const data = parsed.data;
  const hosts = await allowedDownloadHosts();
  const downloadUrl = validateDownloadUrl(data.downloadUrl, hosts);
  const broadcastRef = db.collection("broadcasts").doc();
  const broadcastId = broadcastRef.id;

  await broadcastRef.set({
    ...data,
    downloadUrl,
    status: "publishing",
    createdBy: request.auth.uid,
    createdByEmail: request.auth.token.email || "",
    createdAt: FieldValue.serverTimestamp(),
    targetCount: 0,
    inboxCount: 0,
    fcmAccepted: 0,
    fcmFailed: 0
  });

  let targetCount = 0;
  let inboxCount = 0;
  let fcmAccepted = 0;
  let fcmFailed = 0;
  let lastDoc = null;
  const pageSize = 300;

  try {
    while (true) {
      let query = db.collection("users").where("accountStatus", "==", "active").limit(pageSize);
      if (lastDoc) query = query.startAfter(lastDoc);
      const page = await query.get();
      if (page.empty) break;
      lastDoc = page.docs[page.docs.length - 1];

      const batch = db.batch();
      const tokens = [];
      for (const userDoc of page.docs) {
        const u = userDoc.data();
        const isVip = u.membershipType === "VIP" && u.vipStatus === "active";
        if (data.audience === "vip_members" && !isVip) continue;
        if (data.audience === "free_members" && isVip) continue;

        targetCount++;
        const notifRef = userDoc.ref.collection("notifications").doc(broadcastId);
        batch.set(
          notifRef,
          {
            title: data.title,
            message: data.message,
            type: data.type,
            version: data.version || "",
            channel: data.channel || "",
            downloadUrl,
            releaseNotes: data.releaseNotes || "",
            link: data.link || "",
            broadcastId,
            read: false,
            createdAt: FieldValue.serverTimestamp()
          },
          { merge: true }
        );
        inboxCount++;

        const devices = await userDoc.ref.collection("devices").limit(20).get();
        for (const device of devices.docs) {
          const dev = device.data();
          if (dev.pushEnabled !== false && dev.token) {
            tokens.push({ token: dev.token, ref: device.ref });
          }
        }
      }
      if (inboxCount > 0) await batch.commit();

      for (let i = 0; i < tokens.length; i += 500) {
        const chunk = tokens.slice(i, i + 500);
        const response = await messaging.sendEachForMulticast({
          tokens: chunk.map((t) => t.token),
          notification: { title: data.title, body: data.message },
          data: {
            type: data.type,
            broadcastId,
            downloadUrl: downloadUrl || "",
            version: data.version || ""
          },
          webpush: {
            fcmOptions: { link: downloadUrl || data.link || "/notifications" },
            notification: { icon: "/icons/icon-192.png" }
          }
        });
        fcmAccepted += response.successCount;
        fcmFailed += response.failureCount;
        const invalid = [];
        response.responses.forEach((r, idx) => {
          if (!r.success) {
            const code = r.error?.code || "";
            if (code.includes("registration-token-not-registered") || code.includes("invalid-argument")) {
              invalid.push(chunk[idx].ref);
            }
          }
        });
        if (invalid.length) {
          const cleanup = db.batch();
          invalid.forEach((ref) => cleanup.delete(ref));
          await cleanup.commit().catch(() => {});
        }
      }

      if (page.size < pageSize) break;
    }

    const status = fcmFailed > 0 && fcmAccepted === 0 && targetCount > 0 ? "partial" : "sent";
    await broadcastRef.set(
      { status, targetCount, inboxCount, fcmAccepted, fcmFailed, publishedAt: FieldValue.serverTimestamp() },
      { merge: true }
    );
    await audit(
      "adminAudit",
      { uid: request.auth.uid, email: request.auth.token.email || "" },
      "broadcast.publish",
      broadcastId,
      null,
      { targetCount, inboxCount, fcmAccepted, fcmFailed, status }
    );
    return { ok: true, broadcastId, targetCount, inboxCount, fcmAccepted, fcmFailed, status };
  } catch (err) {
    await broadcastRef.set({ status: "failed", error: err.message || "Broadcast failed" }, { merge: true }).catch(() => {});
    throw new HttpsError("internal", err.message || "Broadcast failed.");
  }
});

/* ------------------------------------------------------------------
   3. Public Maintenance Status
   ------------------------------------------------------------------ */
exports.appStatus = onRequest({ region: REGION, cors: true }, async (_req, res) => {
  try {
    const snap = await db.doc("appConfig/public").get();
    const data = snap.exists ? snap.data() : {};
    res.set("Cache-Control", "public, max-age=10, stale-while-revalidate=20");
    res.status(200).json({
      maintenanceMode: Boolean(data.maintenanceMode),
      maintenanceHeadline: data.maintenanceHeadline || "Scheduled Maintenance",
      maintenanceMessage: data.maintenanceMessage || "",
      expectedReopenAt: data.expectedReopenAt || null,
      updatedAt: data.updatedAt || null
    });
  } catch {
    res.status(500).json({ error: { code: "STATUS_UNAVAILABLE", message: "Could not read app status." } });
  }
});

/* ------------------------------------------------------------------
   4. Review Community Verdict Aggregation
   ------------------------------------------------------------------ */
exports.aggregateReviewVerdict = onDocumentWritten(
  { document: "reviews/{reviewId}", database: DATABASE_ID, region: REGION },
  async (event) => {
    const before = event.data?.before?.data();
    const after = event.data?.after?.data();
    const mediaId = after?.mediaId || before?.mediaId;
    if (!mediaId) return;

    const snap = await db
      .collection("reviews")
      .where("mediaId", "==", mediaId)
      .where("status", "==", "approved")
      .limit(500)
      .get();

    const ratings = snap.docs.map((d) => Number(d.data().rating) || 0).filter((n) => n >= 1 && n <= 10);
    const approvedCount = ratings.length;
    const averageRating = approvedCount
      ? Number((ratings.reduce((sum, n) => sum + n, 0) / approvedCount).toFixed(2))
      : 0;

    await db.collection("reviewSummaries").doc(mediaId).set(
      {
        mediaId,
        approvedCount,
        averageRating,
        mustWatchCount: ratings.filter((r) => r >= 8).length,
        goodCount: ratings.filter((r) => r >= 5 && r < 8).length,
        averageBucketCount: ratings.filter((r) => r < 5).length,
        updatedAt: FieldValue.serverTimestamp()
      },
      { merge: true }
    );
  }
);

/* ------------------------------------------------------------------
   5. Scheduled VIP Membership Expiry & Reminders (Hourly)
   ------------------------------------------------------------------ */
exports.expireVipMemberships = onSchedule(
  { schedule: "every 60 minutes", region: REGION, timeoutSeconds: 300 },
  async () => {
    const nowMs = Date.now();
    const snap = await db.collection("vipMemberships").where("status", "==", "active").limit(500).get();

    for (const doc of snap.docs) {
      const m = doc.data();
      const expMs = Date.parse(m.expiresAt || "");
      if (!Number.isFinite(expMs)) continue;

      if (expMs <= nowMs) {
        await doc.ref.set(
          { status: "expired", lastModifiedBy: "system_expiry_job", updatedAt: FieldValue.serverTimestamp() },
          { merge: true }
        );
        await db.collection("users").doc(m.uid).set(
          { membershipType: "FREE", vipStatus: "expired", updatedAt: FieldValue.serverTimestamp() },
          { merge: true }
        );
        try {
          const userRec = await auth.getUser(m.uid);
          const claims = userRec.customClaims || {};
          await auth.setCustomUserClaims(m.uid, { ...claims, vip: false, vipExpiresAt: null });
        } catch {
          // ignore
        }
        await db
          .collection("users")
          .doc(m.uid)
          .collection("notifications")
          .doc(`vip_expired_${doc.id}`)
          .set(
            {
              title: "VIP Membership Expired",
              message: `Your ${m.planName || m.planId} membership has expired. Renew anytime to restore VIP access.`,
              type: "announcement",
              vipEvent: "vip_expired",
              link: "/vip",
              read: false,
              createdAt: FieldValue.serverTimestamp()
            },
            { merge: true }
          );
        await audit(
          "vipAudit",
          { uid: "system_expiry_job", email: "system" },
          "vip.membership.expired",
          doc.id,
          { status: "active", expiresAt: m.expiresAt },
          { status: "expired" },
          m.uid
        );
      } else if (expMs - nowMs <= 3 * DAY_MS) {
        const notifRef = db
          .collection("users")
          .doc(m.uid)
          .collection("notifications")
          .doc(`vip_expiring_soon_${doc.id}`);
        const exists = await notifRef.get();
        if (!exists.exists) {
          await notifRef.set({
            title: "VIP Membership Expiring Soon",
            message: `Your ${m.planName || m.planId} membership expires on ${new Date(expMs).toUTCString()}.`,
            type: "announcement",
            vipEvent: "vip_expiring_soon",
            link: "/vip",
            read: false,
            createdAt: FieldValue.serverTimestamp()
          });
        }
      }
    }
  }
);
