import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getAdminAuth, getAdminDb, isFirebaseAdminConfigured } from "@/lib/firebase/admin";
import { FieldValue } from "firebase-admin/firestore";
import {
  checkRateLimit,
  getClientIp,
  jsonError,
  resolveActorFromRequest,
  verifyCsrfHeader,
  verifyFirebaseBearerWithPublicCerts
} from "@/lib/auth/server";
import { CSRF_COOKIE_NAME, SESSION_COOKIE_NAME } from "@/lib/constants";

const SessionRequestSchema = z.object({
  idToken: z.string().min(20)
});

export async function POST(request: NextRequest) {
  const ip = getClientIp(request);
  const rl = checkRateLimit(`session:${ip}`, 20, 60_000);
  if (!rl.allowed) {
    return jsonError("RATE_LIMITED", "Too many authentication attempts. Please wait.", 429);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("INVALID_JSON", "Request body must be valid JSON.", 422);
  }

  const parsed = SessionRequestSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError("VALIDATION_ERROR", "Valid Firebase ID token is required.", 422);
  }

  if (!isFirebaseAdminConfigured()) {
    try {
      const decoded = await verifyFirebaseBearerWithPublicCerts(parsed.data.idToken);
      const isAdmin = decoded.admin === true || decoded.role === "admin";
      return NextResponse.json({
        ok: true,
        mode: "bearer_verified",
        uid: String(decoded.uid || ""),
        email: String(decoded.email || ""),
        role: isAdmin ? "admin" : "user",
        isAdmin
      });
    } catch {
      return jsonError("UNAUTHENTICATED", "Could not establish authenticated session.", 401);
    }
  }

  try {
    const auth = getAdminAuth();
    const decoded = await auth.verifyIdToken(parsed.data.idToken, true);
    const expiresInMs = 5 * 24 * 60 * 60 * 1000;
    const sessionCookie = await auth.createSessionCookie(parsed.data.idToken, { expiresIn: expiresInMs });
    const csrfToken = crypto.randomBytes(24).toString("hex");
    const isAdmin = decoded.admin === true || decoded.role === "admin";
    const secure = process.env.NODE_ENV === "production";

    const response = NextResponse.json({
      ok: true,
      uid: decoded.uid,
      email: decoded.email || "",
      role: isAdmin ? "admin" : "user",
      isAdmin,
      csrfToken
    });

    response.cookies.set(SESSION_COOKIE_NAME, sessionCookie, {
      httpOnly: true,
      secure,
      sameSite: "lax",
      path: "/",
      maxAge: Math.floor(expiresInMs / 1000)
    });
    response.cookies.set(CSRF_COOKIE_NAME, csrfToken, {
      httpOnly: false,
      secure,
      sameSite: "lax",
      path: "/",
      maxAge: Math.floor(expiresInMs / 1000)
    });

    return response;
  } catch (err) {
    const db = getAdminDb();
    await db.collection("adminAudit").add({
      actorUid: "anonymous",
      actorEmail: "",
      action: "auth.session.failed",
      entity: ip,
      after: { reason: err instanceof Error ? err.message : "invalid_token" },
      createdAt: FieldValue.serverTimestamp()
    }).catch(() => {});
    return jsonError("UNAUTHENTICATED", "Could not verify Firebase ID token.", 401);
  }
}

export async function DELETE(request: NextRequest) {
  const { actor } = await resolveActorFromRequest(request);
  if (actor && actor.authMethod === "session_cookie") {
    const csrfErr = verifyCsrfHeader(request);
    if (csrfErr) return csrfErr;
  }

  if (actor && isFirebaseAdminConfigured()) {
    await getAdminAuth().revokeRefreshTokens(actor.uid).catch(() => {});
  }

  const response = NextResponse.json({ ok: true });
  response.cookies.delete(SESSION_COOKIE_NAME);
  response.cookies.delete(CSRF_COOKIE_NAME);
  return response;
}
