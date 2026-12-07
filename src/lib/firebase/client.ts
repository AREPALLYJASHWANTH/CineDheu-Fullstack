import { initializeApp, getApps, getApp, type FirebaseApp } from "firebase/app";
import { getAuth, setPersistence, browserLocalPersistence, type Auth } from "firebase/auth";
import { getFirestore, type Firestore } from "firebase/firestore";
import { getMessaging, isSupported as isMessagingSupported, type Messaging } from "firebase/messaging";
import { PUBLIC_FIREBASE_CONFIG, PUBLIC_FIREBASE_VAPID_KEY } from "../constants";

let appInstance: FirebaseApp | null = null;
let authInstance: Auth | null = null;
let dbInstance: Firestore | null = null;

export function getFirebaseClientApp(): FirebaseApp {
  if (appInstance) return appInstance;
  appInstance = getApps().length ? getApp() : initializeApp(PUBLIC_FIREBASE_CONFIG);
  return appInstance;
}

export function getFirebaseClientAuth(): Auth {
  if (authInstance) return authInstance;
  const auth = getAuth(getFirebaseClientApp());
  if (typeof window !== "undefined") {
    setPersistence(auth, browserLocalPersistence).catch(() => {});
  }
  authInstance = auth;
  return auth;
}

export function getFirebaseClientDb(): Firestore {
  if (dbInstance) return dbInstance;
  const dbId = PUBLIC_FIREBASE_CONFIG.databaseId;
  dbInstance =
    dbId && dbId !== "(default)"
      ? getFirestore(getFirebaseClientApp(), dbId)
      : getFirestore(getFirebaseClientApp());
  return dbInstance;
}

export function getPublicVapidKey(): string {
  return PUBLIC_FIREBASE_VAPID_KEY.trim();
}

export async function getFirebaseClientMessaging(): Promise<Messaging | null> {
  if (typeof window === "undefined") return null;
  const vapidKey = getPublicVapidKey();
  if (!vapidKey) return null;
  try {
    const supported = await isMessagingSupported();
    if (!supported) return null;
    return getMessaging(getFirebaseClientApp());
  } catch {
    return null;
  }
}

export function isVapidConfigured(): boolean {
  return Boolean(getPublicVapidKey());
}
