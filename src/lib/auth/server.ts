import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { getAdminAuth, isFirebaseAdminConfigured } from "../firebase/admin";
import { CSRF_COOKIE_NAME, SESSION_COOKIE_NAME } from "../constants";

export interface AuthenticatedActor {
  uid: string;
  email: string;
  emailVerified: boolean;
  role: "user" | "admin";
  isAdmin: boolean;
  claims: Record<string, unknown>;
  authMethod: "bearer" | "session_cookie";
}

export function jsonError(code: string, message: string, status: number, extra?: Record<string, unknown>) {
  return NextResponse.json(
    {
      error: {
        code,
        message,
        ...(extra || {})
      }
    },
    { status }
  );
}

export interface TokenVerifier {
  verifyIdToken: (token: string, checkRevoked?: boolean) => Promise<Record<string, unknown>>;
  verifySessionCookie: (cookie: string, checkRevoked?: boolean) => Promise<Record<string, unknown>>;
}

let customVerifierForTests: TokenVerifier | null = null;

export function setAuthVerifierForTests(verifier: TokenVerifier | null) {
  if (process.env.NODE_ENV !== "test" && !process.env.VITEST) {
    throw new Error("setAuthVerifierForTests is only permitted in test environments.");
  }
  customVerifierForTests = verifier;
}

function getVerifier(): TokenVerifier | null {
  if (customVerifierForTests) return customVerifierForTests;
  if (!isFirebaseAdminConfigured()) return null;
  const auth = getAdminAuth();
  return {
    verifyIdToken: (t, checkRevoked = true) =>
      auth.verifyIdToken(t, checkRevoked) as Promise<Record<string, unknown>>,
    verifySessionCookie: (c, checkRevoked = true) =>
      auth.verifySessionCookie(c, checkRevoked) as Promise<Record<string, unknown>>
  };
}

function extractActorFromClaims(
  decoded: Record<string, unknown>,
  authMethod: "bearer" | "session_cookie"
): AuthenticatedActor {
  const isAdmin = decoded.admin === true || decoded.role === "admin";
  return {
    uid: String(decoded.uid || decoded.sub || ""),
    email: String(decoded.email || ""),
    emailVerified: decoded.email_verified === true,
    role: isAdmin ? "admin" : "user",
    isAdmin,
    claims: decoded,
    authMethod
  };
}

export async function resolveActorFromRequest(
  request: NextRequest | Request
): Promise<{ actor: AuthenticatedActor | null; error?: NextResponse }> {
  const authHeader = request.headers.get("authorization") || "";
  const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
  const bearerToken = bearerMatch ? bearerMatch[1].trim() : "";

  let sessionCookie = "";
  if ("cookies" in request && typeof request.cookies?.get === "function") {
    sessionCookie = request.cookies.get(SESSION_COOKIE_NAME)?.value || "";
  } else {
    const cookieHeader = request.headers.get("cookie") || "";
    const match = cookieHeader.match(new RegExp(`(?:^|;\\s*)${SESSION_COOKIE_NAME}=([^;]+)`));
    sessionCookie = match ? decodeURIComponent(match[1]) : "";
  }

  if (!bearerToken && !sessionCookie) {
    return { actor: null };
  }

  const verifier = getVerifier();
  if (!verifier) {
    return {
      actor: null,
      error: jsonError(
        "FIREBASE_ADMIN_NOT_CONFIGURED",
        "Server authentication verification requires Firebase Admin SDK credentials.",
        503
      )
    };
  }

  try {
    if (bearerToken) {
      const decoded = await verifier.verifyIdToken(bearerToken, true);
      const actor = extractActorFromClaims(decoded, "bearer");
      if (!actor.uid) {
        return {
          actor: null,
          error: jsonError("UNAUTHENTICATED", "Invalid authentication token.", 401)
        };
      }
      return { actor };
    }

    const decoded = await verifier.verifySessionCookie(sessionCookie, true);
    const actor = extractActorFromClaims(decoded, "session_cookie");
    if (!actor.uid) {
      return {
        actor: null,
        error: jsonError("UNAUTHENTICATED", "Invalid session cookie.", 401)
      };
    }
    return { actor };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Authentication failed.";
    const isRevoked = msg.toLowerCase().includes("revoked");
    return {
      actor: null,
      error: jsonError(
        isRevoked ? "SESSION_REVOKED" : "UNAUTHENTICATED",
        isRevoked ? "Your session has been revoked. Please sign in again." : "Invalid or expired authentication credentials.",
        401
      )
    };
  }
}

export async function requireUser(
  request: NextRequest | Request,
  opts?: { requireCsrfForCookie?: boolean }
): Promise<{ actor: AuthenticatedActor; error?: never } | { actor?: never; error: NextResponse }> {
  const { actor, error } = await resolveActorFromRequest(request);
  if (error) return { error };
  if (!actor) {
    return {
      error: jsonError("UNAUTHENTICATED", "Authentication is required.", 401)
    };
  }
  if (opts?.requireCsrfForCookie && actor.authMethod === "session_cookie") {
    const csrfError = verifyCsrfHeader(request);
    if (csrfError) return { error: csrfError };
  }
  return { actor };
}

export async function requireAdmin(
  request: NextRequest | Request,
  opts?: { requireCsrfForCookie?: boolean }
): Promise<{ actor: AuthenticatedActor; error?: never } | { actor?: never; error: NextResponse }> {
  const res = await requireUser(request, opts);
  if (res.error) return res;
  if (!res.actor.isAdmin) {
    return {
      error: jsonError("PERMISSION_DENIED", "Verified administrator privileges are required.", 403)
    };
  }
  return { actor: res.actor };
}

export function verifyCsrfHeader(request: NextRequest | Request): NextResponse | null {
  const headerToken = request.headers.get("x-csrf-token") || "";
  let cookieToken = "";
  if ("cookies" in request && typeof request.cookies?.get === "function") {
    cookieToken = request.cookies.get(CSRF_COOKIE_NAME)?.value || "";
  } else {
    const cookieHeader = request.headers.get("cookie") || "";
    const match = cookieHeader.match(new RegExp(`(?:^|;\\s*)${CSRF_COOKIE_NAME}=([^;]+)`));
    cookieToken = match ? decodeURIComponent(match[1]) : "";
  }
  if (!headerToken || !cookieToken) {
    return jsonError("CSRF_INVALID", "Missing CSRF verification token.", 403);
  }
  const a = Buffer.from(headerToken);
  const b = Buffer.from(cookieToken);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return jsonError("CSRF_INVALID", "Invalid CSRF verification token.", 403);
  }
  return null;
}

const rateBuckets = new Map<string, number[]>();

export function checkRateLimit(
  key: string,
  maxRequests: number,
  windowMs: number
): { allowed: boolean; remaining: number; retryAfterSeconds: number } {
  const now = Date.now();
  const cutoff = now - windowMs;
  const timestamps = (rateBuckets.get(key) || []).filter((t) => t > cutoff);
  if (timestamps.length >= maxRequests) {
    const oldest = timestamps[0] || now;
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    rateBuckets.set(key, timestamps);
    return { allowed: false, remaining: 0, retryAfterSeconds };
  }
  timestamps.push(now);
  rateBuckets.set(key, timestamps);
  if (rateBuckets.size > 5000) {
    for (const [k, list] of rateBuckets.entries()) {
      if (!list.length || list[list.length - 1] <= cutoff) {
        rateBuckets.delete(k);
      }
    }
  }
  return {
    allowed: true,
    remaining: Math.max(0, maxRequests - timestamps.length),
    retryAfterSeconds: 0
  };
}

export function getClientIp(request: NextRequest | Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim();
  return request.headers.get("x-real-ip") || "unknown";
}

export function resetRateLimitsForTests() {
  if (process.env.NODE_ENV === "test" || process.env.VITEST) {
    rateBuckets.clear();
  }
}
