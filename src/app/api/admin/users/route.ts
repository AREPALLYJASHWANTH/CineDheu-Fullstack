import { NextResponse, type NextRequest } from "next/server";
import { jsonError, requireAdmin } from "@/lib/auth/server";
import { getAdminDb, isFirebaseAdminConfigured } from "@/lib/firebase/admin";
import { fsRestListCollection } from "@/lib/firebase/firestore-rest";
import { toIsoStringSafe } from "@/lib/utils";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const authRes = await requireAdmin(request);
  if (authRes.error) return authRes.error;
  if (!isFirebaseAdminConfigured()) {
    if (!authRes.actor.bearerToken) {
      return jsonError("FIREBASE_ADMIN_NOT_CONFIGURED", "Firebase Admin SDK is required.", 503);
    }
    const docs = await fsRestListCollection("users", authRes.actor.bearerToken, 300).catch(() => []);
    const users = docs.map((d) => ({
      uid: String(d.data.uid || d.id),
      email: String(d.data.email || ""),
      displayName: String(d.data.displayName || ""),
      photoURL: String(d.data.photoURL || ""),
      role: d.data.role === "admin" ? "admin" : "user",
      accountStatus: String(d.data.accountStatus || "active"),
      membershipType: d.data.membershipType === "VIP" ? "VIP" : "FREE",
      vipStatus: String(d.data.vipStatus || "none"),
      vipPlanName: String(d.data.vipPlanName || ""),
      vipExpiresAt: toIsoStringSafe(d.data.vipExpiresAt),
      createdAt: toIsoStringSafe(d.data.createdAt),
      lastSeenAt: toIsoStringSafe(d.data.lastSeenAt)
    }));
    return NextResponse.json({ users, firebaseAdminConfigured: false });
  }

  const db = getAdminDb();
  let snap;
  try {
    snap = await db.collection("users").orderBy("createdAt", "desc").limit(300).get();
  } catch {
    snap = await db.collection("users").limit(300).get();
  }

  const users = snap.docs.map((d) => {
    const data = d.data();
    return {
      uid: String(data.uid || d.id),
      email: String(data.email || ""),
      displayName: String(data.displayName || ""),
      photoURL: String(data.photoURL || ""),
      role: data.role === "admin" ? "admin" : "user",
      accountStatus: String(data.accountStatus || "active"),
      membershipType: data.membershipType === "VIP" ? "VIP" : "FREE",
      vipStatus: String(data.vipStatus || "none"),
      vipPlanName: String(data.vipPlanName || ""),
      vipExpiresAt: toIsoStringSafe(data.vipExpiresAt),
      createdAt: toIsoStringSafe(data.createdAt),
      lastSeenAt: toIsoStringSafe(data.lastSeenAt)
    };
  });

  return NextResponse.json({ users });
}
