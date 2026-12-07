import { NextResponse, type NextRequest } from "next/server";
import { jsonError, requireAdmin } from "@/lib/auth/server";
import { getAdminDb, isFirebaseAdminConfigured } from "@/lib/firebase/admin";
import { toIsoStringSafe } from "@/lib/utils";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const authRes = await requireAdmin(request);
  if (authRes.error) return authRes.error;
  if (!isFirebaseAdminConfigured()) {
    return jsonError("FIREBASE_ADMIN_NOT_CONFIGURED", "Firebase Admin SDK is required.", 503);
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
