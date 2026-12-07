#!/usr/bin/env node
/**
 * CineDheu One-Time First-Admin Bootstrap Script
 *
 * Usage:
 *   export GOOGLE_APPLICATION_CREDENTIALS="/absolute/path/service-account.json"
 *   node scripts/bootstrap-admin.mjs admin@example.com
 *   node scripts/bootstrap-admin.mjs admin@example.com --remove
 */
import { initializeApp, applicationDefault, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, FieldValue } from "firebase-admin/firestore";

const target = process.argv[2];
const remove = process.argv.includes("--remove");

if (!target) {
  console.error("Usage: node scripts/bootstrap-admin.mjs <email-or-uid> [--remove]");
  process.exit(1);
}

function parseServiceAccount(rawValue) {
  const raw = rawValue?.trim();
  if (!raw) return null;
  for (const text of [raw, Buffer.from(raw, "base64").toString("utf8").trim()]) {
    if (!text.startsWith("{")) continue;
    try {
      const obj = JSON.parse(text);
      if (obj?.client_email && obj?.private_key) {
        return {
          projectId: obj.project_id,
          clientEmail: obj.client_email,
          privateKey: String(obj.private_key).replace(/\\n/g, "\n")
        };
      }
    } catch {
      // try next format
    }
  }
  return null;
}

const parsedServiceAccount = parseServiceAccount(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);

if (
  !parsedServiceAccount &&
  !process.env.GOOGLE_APPLICATION_CREDENTIALS &&
  !(process.env.FIREBASE_ADMIN_PROJECT_ID && process.env.FIREBASE_ADMIN_CLIENT_EMAIL && process.env.FIREBASE_ADMIN_PRIVATE_KEY) &&
  !process.env.FIREBASE_AUTH_EMULATOR_HOST
) {
  console.error("Set FIREBASE_SERVICE_ACCOUNT_JSON, GOOGLE_APPLICATION_CREDENTIALS, or FIREBASE_ADMIN_* environment variables.");
  process.exit(1);
}

let adminApp;
if (parsedServiceAccount) {
  adminApp = initializeApp({
    credential: cert({
      projectId: process.env.FIREBASE_ADMIN_PROJECT_ID || parsedServiceAccount.projectId,
      clientEmail: parsedServiceAccount.clientEmail,
      privateKey: parsedServiceAccount.privateKey
    })
  });
} else if (process.env.FIREBASE_ADMIN_CLIENT_EMAIL && process.env.FIREBASE_ADMIN_PRIVATE_KEY) {
  adminApp = initializeApp({
    credential: cert({
      projectId: process.env.FIREBASE_ADMIN_PROJECT_ID,
      clientEmail: process.env.FIREBASE_ADMIN_CLIENT_EMAIL,
      privateKey: process.env.FIREBASE_ADMIN_PRIVATE_KEY.replace(/\\n/g, "\n")
    })
  });
} else if (process.env.FIREBASE_AUTH_EMULATOR_HOST) {
  adminApp = initializeApp({ projectId: process.env.FIREBASE_ADMIN_PROJECT_ID || "gen-lang-client-0032748716" });
} else {
  adminApp = initializeApp({ credential: applicationDefault() });
}

const DEFAULT_DATABASE_ID = "ai-studio-android-streamfl-4b50c6b6-ffa4-45e7-9a34-e79b01156684";
const databaseId = process.env.FIREBASE_AUTH_EMULATOR_HOST || process.env.FIRESTORE_EMULATOR_HOST
  ? "(default)"
  : process.env.FIREBASE_DATABASE_ID || process.env.NEXT_PUBLIC_FIREBASE_DATABASE_ID || DEFAULT_DATABASE_ID;

const auth = getAuth(adminApp);
const db = databaseId && databaseId !== "(default)" ? getFirestore(adminApp, databaseId) : getFirestore(adminApp);

async function main() {
  const user = target.includes("@") ? await auth.getUserByEmail(target) : await auth.getUser(target);
  const existing = user.customClaims || {};
  const claims = remove
    ? { ...existing, admin: false, role: "user" }
    : { ...existing, admin: true, role: "admin" };

  await auth.setCustomUserClaims(user.uid, claims);
  await auth.revokeRefreshTokens(user.uid);

  await db.collection("users").doc(user.uid).set(
    {
      uid: user.uid,
      email: user.email || "",
      role: remove ? "user" : "admin",
      updatedAt: FieldValue.serverTimestamp()
    },
    { merge: true }
  );

  await db.collection("adminAudit").add({
    actorUid: "bootstrap-script",
    actorEmail: "bootstrap-script",
    action: remove ? "admin.bootstrap.remove" : "admin.bootstrap.grant",
    entity: user.uid,
    before: { role: existing.role || "user", admin: Boolean(existing.admin) },
    after: { email: user.email || "", role: claims.role, admin: claims.admin },
    createdAt: FieldValue.serverTimestamp()
  });

  console.log(`${remove ? "Removed" : "Granted"} admin custom claim for ${user.email || user.uid} (${user.uid}).`);
  console.log("The user must sign out and back in to refresh their ID token.");
}

main().catch((err) => {
  console.error("Bootstrap failed:", err?.message || err);
  process.exit(1);
});
