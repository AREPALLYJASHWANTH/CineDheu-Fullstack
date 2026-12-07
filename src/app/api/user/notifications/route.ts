import { NextResponse, type NextRequest } from "next/server";
import { requireUser, jsonError } from "@/lib/auth/server";
import { getAdminDb, isFirebaseAdminConfigured } from "@/lib/firebase/admin";
import { fsRestListCollection } from "@/lib/firebase/firestore-rest";
import { toIsoStringSafe } from "@/lib/utils";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const authRes = await requireUser(request);
  if (authRes.error) return authRes.error;
  if (!isFirebaseAdminConfigured()) {
    if (authRes.actor.bearerToken) {
      const docs = await fsRestListCollection(
        `users/${authRes.actor.uid}/notifications`,
        authRes.actor.bearerToken,
        60
      ).catch(() => []);
      const notifications = docs
        .map((d) => ({
          id: d.id,
          title: String(d.data.title || ""),
          message: String(d.data.message || ""),
          type: String(d.data.type || "announcement"),
          version: String(d.data.version || ""),
          channel: String(d.data.channel || ""),
          downloadUrl: String(d.data.downloadUrl || ""),
          releaseNotes: String(d.data.releaseNotes || ""),
          link: String(d.data.link || ""),
          vipEvent: String(d.data.vipEvent || ""),
          read: Boolean(d.data.read),
          readAt: toIsoStringSafe(d.data.readAt),
          createdAt: toIsoStringSafe(d.data.createdAt)
        }))
        .sort((a, b) => (Date.parse(b.createdAt || "0") || 0) - (Date.parse(a.createdAt || "0") || 0));
      return NextResponse.json({
        notifications,
        unreadCount: notifications.filter((n) => !n.read).length
      });
    }
    return jsonError("FIREBASE_ADMIN_NOT_CONFIGURED", "Notification inbox API requires Firebase Admin credentials.", 503);
  }

  const db = getAdminDb();
  const col = db.collection("users").doc(authRes.actor.uid).collection("notifications");
  let snap;
  try {
    snap = await col.orderBy("createdAt", "desc").limit(60).get();
  } catch {
    snap = await col.limit(60).get();
  }

  const notifications = snap.docs
    .map((d) => {
      const data = d.data();
      return {
        id: d.id,
        title: String(data.title || ""),
        message: String(data.message || ""),
        type: String(data.type || "announcement"),
        version: String(data.version || ""),
        channel: String(data.channel || ""),
        downloadUrl: String(data.downloadUrl || ""),
        releaseNotes: String(data.releaseNotes || ""),
        link: String(data.link || ""),
        vipEvent: String(data.vipEvent || ""),
        read: Boolean(data.read),
        readAt: toIsoStringSafe(data.readAt),
        createdAt: toIsoStringSafe(data.createdAt)
      };
    })
    .sort((a, b) => (Date.parse(b.createdAt || "0") || 0) - (Date.parse(a.createdAt || "0") || 0));

  const unreadCount = notifications.filter((n) => !n.read).length;
  return NextResponse.json({ notifications, unreadCount });
}
