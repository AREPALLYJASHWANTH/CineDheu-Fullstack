import { initializeApp, getApps, cert, applicationDefault, type App } from "firebase-admin/app";
import { getAuth, type Auth } from "firebase-admin/auth";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { getMessaging, type Messaging } from "firebase-admin/messaging";
import { PUBLIC_FIREBASE_CONFIG } from "../constants";

let adminApp: App | null = null;

export function isFirebaseEmulatorActive(): boolean {
  return Boolean(process.env.FIREBASE_AUTH_EMULATOR_HOST || process.env.FIRESTORE_EMULATOR_HOST);
}

export function isFirebaseAdminConfigured(): boolean {
  if (isFirebaseEmulatorActive()) return true;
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
  reason?: string;
} {
  const projectId =
    process.env.FIREBASE_ADMIN_PROJECT_ID ||
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ||
    PUBLIC_FIREBASE_CONFIG.projectId;
  const emulator = isFirebaseEmulatorActive();
  const configured = isFirebaseAdminConfigured();
  return {
    configured,
    emulator,
    projectId,
    reason: configured
      ? undefined
      : "Missing FIREBASE_ADMIN_PROJECT_ID, FIREBASE_ADMIN_CLIENT_EMAIL, FIREBASE_ADMIN_PRIVATE_KEY (or GOOGLE_APPLICATION_CREDENTIALS)."
  };
}

export function getAdminApp(): App {
  if (adminApp) return adminApp;
  const existing = getApps().find((a) => a.name === "cinedheu-admin");
  if (existing) {
    adminApp = existing;
    return existing;
  }

  const projectId =
    process.env.FIREBASE_ADMIN_PROJECT_ID ||
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ||
    PUBLIC_FIREBASE_CONFIG.projectId;

  if (isFirebaseEmulatorActive()) {
    adminApp = initializeApp({ projectId }, "cinedheu-admin");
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
  return getFirestore(getAdminApp());
}

export function getAdminMessaging(): Messaging {
  return getMessaging(getAdminApp());
}
