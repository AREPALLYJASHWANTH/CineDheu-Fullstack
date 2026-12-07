import { afterEach, describe, expect, it } from "vitest";
import { PUBLIC_FIREBASE_VAPID_KEY } from "@/lib/constants";
import {
  getFirebaseAdminStatus,
  getFirestoreDatabaseId,
  isFirebaseAdminConfigured,
  parseServiceAccountJson
} from "@/lib/firebase/admin";

const ENV_KEYS = [
  "FIREBASE_SERVICE_ACCOUNT_JSON",
  "FIREBASE_ADMIN_PROJECT_ID",
  "FIREBASE_ADMIN_CLIENT_EMAIL",
  "FIREBASE_ADMIN_PRIVATE_KEY",
  "FIREBASE_DATABASE_ID",
  "NEXT_PUBLIC_FIREBASE_DATABASE_ID",
  "FIRESTORE_EMULATOR_DATABASE_ID",
  "GOOGLE_APPLICATION_CREDENTIALS",
  "FIREBASE_AUTH_EMULATOR_HOST",
  "FIRESTORE_EMULATOR_HOST"
] as const;

const ORIGINAL_ENV = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));

const FAKE_SERVICE_ACCOUNT = {
  type: "service_account",
  project_id: "sample-project-12345",
  private_key_id: "key123",
  private_key: "-----BEGIN PRIVATE KEY-----\\nFAKEKEYDATA==\\n-----END PRIVATE KEY-----\\n",
  client_email: "firebase-adminsdk@sample-project-12345.iam.gserviceaccount.com"
};

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (ORIGINAL_ENV[key] === undefined) delete process.env[key];
    else process.env[key] = ORIGINAL_ENV[key];
  }
});

describe("Firebase Admin credential parsing & configuration", () => {
  it("parses raw FIREBASE_SERVICE_ACCOUNT_JSON and normalizes escaped newlines", () => {
    for (const key of ENV_KEYS) delete process.env[key];
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON = JSON.stringify(FAKE_SERVICE_ACCOUNT);

    const parsed = parseServiceAccountJson(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
    expect(parsed?.projectId).toBe("sample-project-12345");
    expect(parsed?.clientEmail).toBe("firebase-adminsdk@sample-project-12345.iam.gserviceaccount.com");
    expect(parsed?.privateKey).toContain("\nFAKEKEYDATA==\n");
    expect(isFirebaseAdminConfigured()).toBe(true);
    expect(getFirebaseAdminStatus().projectId).toBe("sample-project-12345");
    expect(getFirebaseAdminStatus().configured).toBe(true);
  });

  it("parses base64-encoded FIREBASE_SERVICE_ACCOUNT_JSON", () => {
    for (const key of ENV_KEYS) delete process.env[key];
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON = Buffer.from(
      JSON.stringify(FAKE_SERVICE_ACCOUNT),
      "utf8"
    ).toString("base64");

    const parsed = parseServiceAccountJson(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
    expect(parsed?.projectId).toBe("sample-project-12345");
    expect(isFirebaseAdminConfigured()).toBe(true);
  });

  it("rejects malformed FIREBASE_SERVICE_ACCOUNT_JSON without exposing its value", () => {
    for (const key of ENV_KEYS) delete process.env[key];
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON = "not-valid-json-secret-value";

    expect(parseServiceAccountJson(process.env.FIREBASE_SERVICE_ACCOUNT_JSON)).toBeNull();
    expect(isFirebaseAdminConfigured()).toBe(false);
    const status = getFirebaseAdminStatus();
    expect(status.configured).toBe(false);
    expect(status.reason).toContain("FIREBASE_SERVICE_ACCOUNT_JSON");
    expect(status.reason).not.toContain("secret-value");
  });

  it("retains backwards compatibility with split FIREBASE_ADMIN_* variables", () => {
    for (const key of ENV_KEYS) delete process.env[key];
    process.env.FIREBASE_ADMIN_PROJECT_ID = "split-project";
    process.env.FIREBASE_ADMIN_CLIENT_EMAIL = "svc@split-project.iam.gserviceaccount.com";
    process.env.FIREBASE_ADMIN_PRIVATE_KEY =
      "-----BEGIN PRIVATE KEY-----\\nSPLITKEY\\n-----END PRIVATE KEY-----";

    expect(isFirebaseAdminConfigured()).toBe(true);
    expect(getFirebaseAdminStatus().projectId).toBe("split-project");
  });

  it("uses named production Firestore database ID by default and (default) in emulators", () => {
    for (const key of ENV_KEYS) delete process.env[key];
    expect(getFirestoreDatabaseId()).toBe(
      "ai-studio-android-streamfl-4b50c6b6-ffa4-45e7-9a34-e79b01156684"
    );

    process.env.FIREBASE_DATABASE_ID = "custom-db";
    expect(getFirestoreDatabaseId()).toBe("custom-db");

    process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080";
    expect(getFirestoreDatabaseId()).toBe("(default)");
  });

  it("provides a valid uncompressed P-256 Web Push VAPID public key fallback", () => {
    const raw = Buffer.from(PUBLIC_FIREBASE_VAPID_KEY.trim(), "base64url");
    expect(raw.length).toBe(65);
    expect(raw[0]).toBe(0x04);
  });
});
