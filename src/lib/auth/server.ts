import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { getAdminAuth, isFirebaseAdminConfigured } from "../firebase/admin";
import { CSRF_COOKIE_NAME, PUBLIC_FIREBASE_CONFIG, SESSION_COOKIE_NAME } from "../constants";

export interface AuthenticatedActor {
  uid: string;
  email: string;
  emailVerified: boolean;
  role: "user" | "admin";
  isAdmin: boolean;
  claims: Record<string, unknown>;
  authMethod: "bearer" | "session_cookie";
  bearerToken?: string;
}

const GOOGLE_CERT_URL =
  "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";

let cachedGoogleCerts: { certs: Record<string, string>; expiresAt: number } | null = null;

async function getGoogleFirebasePublicCerts(): Promise<Record<string, string>> {
  if (cachedGoogleCerts && Date.now() < cachedGoogleCerts.expiresAt) {
    return cachedGoogleCerts.certs;
  }
  const res = await fetch(GOOGLE_CERT_URL, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) {
    throw new Error(`Could not fetch Google Firebase public certs (HTTP ${res.status}).`);
  }
  const certs = (await res.json()) as Record<string, string>;
  const cc = res.headers.get("cache-control") || "";
  const maxAgeMatch = cc.match(/max-age=(\d+)/i);
  const ttlMs = maxAgeMatch ? Math.max(60, Number(maxAgeMatch[1])) * 1000 : 3600_000;
  cachedGoogleCerts = { certs, expiresAt: Date.now() + ttlMs };
  return certs;
}

export async function verifyFirebaseBearerWithPublicCerts(
  idToken: string
): Promise<Record<string, unknown>> {
  const parts = idToken.split(".");
  if (parts.length !== 3) throw new Error("Malformed JWT.");
  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(Buffer.from(headerB64, "base64url").toString("utf8")) as Record<string, unknown>;
  const payload = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8")) as Record<string, unknown>;

  if (header.alg !== "RS256" || typeof header.kid !== "string" || !header.kid) {
    throw new Error("Unsupported JWT header.");
  }

  let certs = await getGoogleFirebasePublicCerts();
  let pem = certs[header.kid];
  if (!pem) {
    cachedGoogleCerts = null;
    certs = await getGoogleFirebasePublicCerts();
    pem = certs[header.kid];
  }
  if (!pem) throw new Error("Unknown Firebase signing key.");

  const verified = crypto.verify(
    "RSA-SHA256",
    Buffer.from(`${headerB64}.${payloadB64}`),
    pem,
    Buffer.from(sigB64, "base64url")
  );
  if (!verified) throw new Error("Invalid Firebase JWT signature.");

  const projectId = PUBLIC_FIREBASE_CONFIG.projectId;
  const nowSec = Math.floor(Date.now() / 1000);
  const exp = Number(payload.exp || 0);
  const iat = Number(payload.iat || 0);
  const sub = String(payload.sub || "");
  if (!sub) throw new Error("Missing JWT subject.");
  if (payload.aud !== projectId) throw new Error("JWT audience mismatch.");
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) throw new Error("JWT issuer mismatch.");
  if (!Number.isFinite(exp) || exp <= nowSec) throw new Error("JWT expired.");
  if (!Number.isFinite(iat) || iat > nowSec + 300) throw new Error("JWT issued-at invalid.");

  return {
    ...payload,
    uid: sub
  };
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
  authMethod: "bearer" | "session_cookie",
  bearerToken?: string
): AuthenticatedActor {
  const isAdmin = decoded.admin === true || decoded.role === "admin";
  return {
    uid: String(decoded.uid || decoded.sub || ""),
    email: String(decoded.email || ""),
    emailVerified: decoded.email_verified === true,
    role: isAdmin ? "admin" : "user",
    isAdmin,
    claims: decoded,
    authMethod,
    bearerToken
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
  if (!verifier && !bearerToken) {
    return {
      actor: null,
      error: jsonError(
        "FIREBASE_ADMIN_NOT_CONFIGURED",
        "Session cookie verification requires Firebase Admin SDK credentials.",
        503
      )
    };
  }

  try {
    if (bearerToken) {
      const decoded = verifier
        ? await verifier.verifyIdToken(bearerToken, true)
        : await verifyFirebaseBearerWithPublicCerts(bearerToken);
      const actor = extractActorFromClaims(decoded, "bearer", bearerToken);
      if (!actor.uid) {
        return {
          actor: null,
          error: jsonError("UNAUTHENTICATED", "Invalid authentication token.", 401)
        };
      }
      return { actor };
    }

    const decoded = await verifier!.verifySessionCookie(sessionCookie, true);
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
