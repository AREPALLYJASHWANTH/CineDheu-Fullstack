import { initializeApp, getApps, cert, applicationDefault, type App } from "firebase-admin/app";
import { getAuth, type Auth } from "firebase-admin/auth";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { getMessaging, type Messaging } from "firebase-admin/messaging";
import { PUBLIC_FIREBASE_CONFIG } from "../constants";

let adminApp: App | null = null;

export interface ParsedServiceAccount {
  projectId?: string;
  clientEmail: string;
  privateKey: string;
}

/**
 * Parses a Firebase Admin service account credential from either raw JSON or base64-encoded JSON.
 */
export function parseServiceAccountJson(rawValue?: string): ParsedServiceAccount | null {
  const raw = rawValue?.trim();
  if (!raw) return null;

  const tryParse = (text: string): Record<string, unknown> | null => {
    try {
      const parsed = JSON.parse(text);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : null;
    } catch {
      return null;
    }
  };

  let candidate = raw;
  if (
    (candidate.startsWith("'") && candidate.endsWith("'")) ||
    (candidate.startsWith('"') && candidate.endsWith('"') && !candidate.startsWith('"{'))
  ) {
    candidate = candidate.slice(1, -1).trim();
  }

  let obj = candidate.startsWith("{") ? tryParse(candidate) : null;
  if (!obj) {
    try {
      const decoded = Buffer.from(candidate, "base64").toString("utf8").trim();
      if (decoded.startsWith("{")) {
        obj = tryParse(decoded);
      }
    } catch {
      obj = null;
    }
  }
  if (!obj) return null;

  const projectId =
    typeof obj.project_id === "string"
      ? obj.project_id.trim()
      : typeof obj.projectId === "string"
        ? obj.projectId.trim()
        : undefined;
  const clientEmail =
    typeof obj.client_email === "string"
      ? obj.client_email.trim()
      : typeof obj.clientEmail === "string"
        ? obj.clientEmail.trim()
        : "";
  const rawPrivateKey =
    typeof obj.private_key === "string"
      ? obj.private_key
      : typeof obj.privateKey === "string"
        ? obj.privateKey
        : "";
  const privateKey = rawPrivateKey.replace(/\\n/g, "\n").trim();

  if (!clientEmail || !clientEmail.includes("@") || !privateKey.includes("PRIVATE KEY")) {
    return null;
  }

  return { projectId: projectId || undefined, clientEmail, privateKey };
}

export function isFirebaseEmulatorActive(): boolean {
  return Boolean(process.env.FIREBASE_AUTH_EMULATOR_HOST || process.env.FIRESTORE_EMULATOR_HOST);
}

export function getFirestoreDatabaseId(): string {
  if (isFirebaseEmulatorActive()) {
    return process.env.FIRESTORE_EMULATOR_DATABASE_ID?.trim() || "(default)";
  }
  return (
    process.env.FIREBASE_DATABASE_ID?.trim() ||
    process.env.NEXT_PUBLIC_FIREBASE_DATABASE_ID?.trim() ||
    PUBLIC_FIREBASE_CONFIG.databaseId
  );
}

export function isFirebaseAdminConfigured(): boolean {
  if (isFirebaseEmulatorActive()) return true;
  if (parseServiceAccountJson(process.env.FIREBASE_SERVICE_ACCOUNT_JSON)) return true;
  if (process.env.GOOGLE_APPLICATION_CREDENTIALS) return true;
  return Boolean(
    process.env.FIREBASE_ADMIN_PROJECT_ID &&
      process.env.FIREBASE_ADMIN_CLIENT_EMAIL &&
      process.env.FIREBASE_ADMIN_PRIVATE_KEY
  );
}

export function getFirebaseAdminStatus(): {
  configured: boolean;
  emulator: boolean;
  projectId: string;
  databaseId: string;
  reason?: string;
} {
  const parsedJson = parseServiceAccountJson(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
  const projectId =
    process.env.FIREBASE_ADMIN_PROJECT_ID ||
    parsedJson?.projectId ||
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ||
    PUBLIC_FIREBASE_CONFIG.projectId;
  const databaseId = getFirestoreDatabaseId();
  const emulator = isFirebaseEmulatorActive();
  const configured = isFirebaseAdminConfigured();
  const hasRawJson = Boolean(process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim());
  return {
    configured,
    emulator,
    projectId,
    databaseId,
    reason: configured
      ? undefined
      : hasRawJson
        ? "FIREBASE_SERVICE_ACCOUNT_JSON is invalid or incomplete; provide raw or base64 service-account JSON."
        : "Missing FIREBASE_SERVICE_ACCOUNT_JSON, FIREBASE_ADMIN_* credentials, or GOOGLE_APPLICATION_CREDENTIALS."
  };
}

export function getAdminApp(): App {
  if (adminApp) return adminApp;
  const existing = getApps().find((a) => a.name === "cinedheu-admin");
  if (existing) {
    adminApp = existing;
    return existing;
  }

  const parsedJson = parseServiceAccountJson(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
  const projectId =
    process.env.FIREBASE_ADMIN_PROJECT_ID ||
    parsedJson?.projectId ||
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ||
    PUBLIC_FIREBASE_CONFIG.projectId;

  if (isFirebaseEmulatorActive()) {
    adminApp = initializeApp({ projectId }, "cinedheu-admin");
    return adminApp;
  }

  if (parsedJson) {
    adminApp = initializeApp(
      {
        credential: cert({
          projectId,
          clientEmail: parsedJson.clientEmail,
          privateKey: parsedJson.privateKey
        }),
        projectId
      },
      "cinedheu-admin"
    );
    return adminApp;
  }

  if (
    process.env.FIREBASE_ADMIN_CLIENT_EMAIL &&
    process.env.FIREBASE_ADMIN_PRIVATE_KEY
  ) {
    const privateKey = process.env.FIREBASE_ADMIN_PRIVATE_KEY.replace(/\\n/g, "\n");
    adminApp = initializeApp(
      {
        credential: cert({
          projectId,
          clientEmail: process.env.FIREBASE_ADMIN_CLIENT_EMAIL,
          privateKey
        }),
        projectId
      },
      "cinedheu-admin"
    );
    return adminApp;
  }

  if (process.env.GOOGLE_APPLICATION_CREDENTIALS) {
    adminApp = initializeApp(
      {
        credential: applicationDefault(),
        projectId
      },
      "cinedheu-admin"
    );
    return adminApp;
  }

  throw new Error(
    "FIREBASE_ADMIN_NOT_CONFIGURED: Firebase Admin SDK credentials are not configured on this server."
  );
}

export function getAdminAuth(): Auth {
  return getAuth(getAdminApp());
}

export function getAdminDb(): Firestore {
  const dbId = getFirestoreDatabaseId();
  return dbId && dbId !== "(default)"
    ? getFirestore(getAdminApp(), dbId)
    : getFirestore(getAdminApp());
}

export function getAdminMessaging(): Messaging {
  return getMessaging(getAdminApp());
}
