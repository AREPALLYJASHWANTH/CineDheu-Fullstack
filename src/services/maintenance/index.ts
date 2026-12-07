import { NextResponse, type NextRequest } from "next/server";
import { getAdminDb, isFirebaseAdminConfigured } from "@/lib/firebase/admin";
import { resolveActorFromRequest } from "@/lib/auth/server";
import { CACHE_TTL_MS, DEFAULT_ALLOWED_DOWNLOAD_HOSTS, PUBLIC_FIREBASE_CONFIG } from "@/lib/constants";
import { toIsoStringSafe } from "@/lib/utils";

export interface PublicAppConfig {
  appName: string;
  supportEmail: string;
  banner: string;
  maintenanceMode: boolean;
  maintenanceHeadline: string;
  maintenanceMessage: string;
  maintenanceStatusNote: string;
  expectedReopenAt: string | null;
  defaultQuality: "auto" | "4K" | "1080p" | "720p" | "480p";
  defaultAutoplayNext: boolean;
  allowedDownloadHosts: string[];
  hiddenSections: string[];
  sectionOrder: string[];
  hiddenOtt: string[];
  ottOrder: string[];
  hiddenGenres: string[];
  genreOrder: string[];
  hiddenLanguages: string[];
  languageOrder: string[];
  vipCategories: string[];
  featureFlags: {
    guestBrowsing: boolean;
    reviewsEnabled: boolean;
    aiEnabled: boolean;
    downloadsEnabled: boolean;
    requireEmailVerification: boolean;
    vipSubscriptionsEnabled: boolean;
    googleSignInEnabled: boolean;
  };
  promoBanner: {
    enabled: boolean;
    eyebrow: string;
    title: string;
    subtitle: string;
    ctaLabel: string;
    ctaHref: string;
    imageUrl: string;
  };
  updatedAt: string | null;
  updatedBy?: string | null;
}

export const DEFAULT_APP_CONFIG: PublicAppConfig = {
  appName: "NovaFilm",
  supportEmail: "",
  banner: "",
  maintenanceMode: false,
  maintenanceHeadline: "Scheduled Maintenance",
  maintenanceMessage: "NovaFilm is getting a tune-up. We will be back shortly.",
  maintenanceStatusNote: "",
  expectedReopenAt: null,
  defaultQuality: "auto",
  defaultAutoplayNext: true,
  allowedDownloadHosts: DEFAULT_ALLOWED_DOWNLOAD_HOSTS,
  hiddenSections: [],
  sectionOrder: [],
  hiddenOtt: [],
  ottOrder: [],
  hiddenGenres: [],
  genreOrder: [],
  hiddenLanguages: [],
  languageOrder: [],
  vipCategories: [],
  featureFlags: {
    guestBrowsing: true,
    reviewsEnabled: true,
    aiEnabled: true,
    downloadsEnabled: true,
    requireEmailVerification: false,
    vipSubscriptionsEnabled: true,
    googleSignInEnabled: false
  },
  promoBanner: {
    enabled: false,
    eyebrow: "Spotlight",
    title: "",
    subtitle: "",
    ctaLabel: "Explore Now",
    ctaHref: "/vip",
    imageUrl: ""
  },
  updatedAt: null,
  updatedBy: null
};

let cachedConfig: { data: PublicAppConfig; fetchedAt: number } | null = null;
let testConfigOverride: Partial<PublicAppConfig> | null = null;

export function invalidateMaintenanceCache() {
  cachedConfig = null;
}

export function setAppConfigForTests(override: Partial<PublicAppConfig> | null) {
  if (process.env.NODE_ENV !== "test" && !process.env.VITEST) {
    throw new Error("setAppConfigForTests is only allowed in test environments.");
  }
  testConfigOverride = override;
  cachedConfig = null;
}

function mergeConfig(raw: Record<string, unknown> | undefined): PublicAppConfig {
  const r = raw || {};
  const flags = (r.featureFlags && typeof r.featureFlags === "object"
    ? r.featureFlags
    : {}) as Record<string, unknown>;
  return {
    ...DEFAULT_APP_CONFIG,
    appName: typeof r.appName === "string" && r.appName.trim() ? r.appName.trim() : DEFAULT_APP_CONFIG.appName,
    supportEmail: typeof r.supportEmail === "string" ? r.supportEmail : "",
    banner: typeof r.banner === "string" ? r.banner : "",
    maintenanceMode: Boolean(r.maintenanceMode),
    maintenanceHeadline:
      typeof r.maintenanceHeadline === "string" && r.maintenanceHeadline.trim()
        ? r.maintenanceHeadline
        : DEFAULT_APP_CONFIG.maintenanceHeadline,
    maintenanceMessage:
      typeof r.maintenanceMessage === "string" && r.maintenanceMessage.trim()
        ? r.maintenanceMessage
        : DEFAULT_APP_CONFIG.maintenanceMessage,
    maintenanceStatusNote: typeof r.maintenanceStatusNote === "string" ? r.maintenanceStatusNote : "",
    expectedReopenAt: toIsoStringSafe(r.expectedReopenAt),
    defaultQuality: (["auto", "4K", "1080p", "720p", "480p"].includes(String(r.defaultQuality))
      ? r.defaultQuality
      : "auto") as PublicAppConfig["defaultQuality"],
    defaultAutoplayNext: r.defaultAutoplayNext !== false,
    allowedDownloadHosts: Array.isArray(r.allowedDownloadHosts) && r.allowedDownloadHosts.length
      ? r.allowedDownloadHosts.map(String)
      : DEFAULT_ALLOWED_DOWNLOAD_HOSTS,
    hiddenSections: Array.isArray(r.hiddenSections) ? r.hiddenSections.map(String) : [],
    sectionOrder: Array.isArray(r.sectionOrder) ? r.sectionOrder.map(String) : [],
    hiddenOtt: Array.isArray(r.hiddenOtt) ? r.hiddenOtt.map(String) : [],
    ottOrder: Array.isArray(r.ottOrder) ? r.ottOrder.map(String) : [],
    hiddenGenres: Array.isArray(r.hiddenGenres) ? r.hiddenGenres.map(String) : [],
    genreOrder: Array.isArray(r.genreOrder) ? r.genreOrder.map(String) : [],
    hiddenLanguages: Array.isArray(r.hiddenLanguages) ? r.hiddenLanguages.map(String) : [],
    languageOrder: Array.isArray(r.languageOrder) ? r.languageOrder.map(String) : [],
    vipCategories: Array.isArray(r.vipCategories) ? r.vipCategories.map(String) : [],
    featureFlags: {
      guestBrowsing: flags.guestBrowsing !== false,
      reviewsEnabled: flags.reviewsEnabled !== false,
      aiEnabled: flags.aiEnabled !== false,
      downloadsEnabled: flags.downloadsEnabled !== false,
      requireEmailVerification: Boolean(flags.requireEmailVerification),
      vipSubscriptionsEnabled: flags.vipSubscriptionsEnabled !== false,
      googleSignInEnabled: Boolean(flags.googleSignInEnabled)
    },
    promoBanner: (() => {
      const pb = (r.promoBanner && typeof r.promoBanner === "object" ? r.promoBanner : {}) as Record<string, unknown>;
      return {
        enabled: Boolean(pb.enabled),
        eyebrow: typeof pb.eyebrow === "string" && pb.eyebrow.trim() ? pb.eyebrow.trim() : "Spotlight",
        title: typeof pb.title === "string" ? pb.title : "",
        subtitle: typeof pb.subtitle === "string" ? pb.subtitle : "",
        ctaLabel: typeof pb.ctaLabel === "string" && pb.ctaLabel.trim() ? pb.ctaLabel.trim() : "Explore Now",
        ctaHref: typeof pb.ctaHref === "string" && pb.ctaHref.trim() ? pb.ctaHref.trim() : "/vip",
        imageUrl: typeof pb.imageUrl === "string" ? pb.imageUrl : ""
      };
    })(),
    updatedAt: toIsoStringSafe(r.updatedAt),
    updatedBy: typeof r.updatedBy === "string" ? r.updatedBy : null
  };
}

function decodeFirestoreRestFields(fields: Record<string, unknown> | undefined): Record<string, unknown> {
  if (!fields) return {};
  const decodeVal = (v: unknown): unknown => {
    if (!v || typeof v !== "object") return undefined;
    const obj = v as Record<string, unknown>;
    if ("stringValue" in obj) return obj.stringValue;
    if ("booleanValue" in obj) return obj.booleanValue;
    if ("integerValue" in obj) return Number(obj.integerValue);
    if ("doubleValue" in obj) return Number(obj.doubleValue);
    if ("timestampValue" in obj) return obj.timestampValue;
    if ("nullValue" in obj) return null;
    if ("arrayValue" in obj) {
      const av = obj.arrayValue as { values?: unknown[] };
      return Array.isArray(av?.values) ? av.values.map(decodeVal) : [];
    }
    if ("mapValue" in obj) {
      const mv = obj.mapValue as { fields?: Record<string, unknown> };
      return decodeFirestoreRestFields(mv?.fields);
    }
    return undefined;
  };
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fields)) {
    out[k] = decodeVal(v);
  }
  return out;
}

export async function getPublicAppConfig(forceRefresh = false): Promise<PublicAppConfig> {
  if (testConfigOverride) {
    return mergeConfig(testConfigOverride as Record<string, unknown>);
  }
  if (!forceRefresh && cachedConfig && Date.now() - cachedConfig.fetchedAt < CACHE_TTL_MS.maintenance) {
    return cachedConfig.data;
  }

  let data = DEFAULT_APP_CONFIG;
  if (isFirebaseAdminConfigured()) {
    try {
      const doc = await getAdminDb().doc("appConfig/public").get();
      if (doc.exists) {
        data = mergeConfig(doc.data() as Record<string, unknown>);
      }
    } catch {
      // keep default or cached on transient Firestore read error
      if (cachedConfig) return cachedConfig.data;
    }
  } else {
    try {
      const projectId = PUBLIC_FIREBASE_CONFIG.projectId;
      const dbId = PUBLIC_FIREBASE_CONFIG.databaseId || "(default)";
      const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(dbId)}/documents/appConfig/public`;
      const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(3500) });
      if (res.ok) {
        const json = (await res.json()) as { fields?: Record<string, unknown> };
        data = mergeConfig(decodeFirestoreRestFields(json.fields));
      }
    } catch {
      if (cachedConfig) return cachedConfig.data;
    }
  }

  cachedConfig = { data, fetchedAt: Date.now() };
  return data;
}

export async function getPublicMaintenanceStatus() {
  const cfg = await getPublicAppConfig();
  return {
    maintenanceMode: cfg.maintenanceMode,
    maintenanceHeadline: cfg.maintenanceHeadline,
    maintenanceMessage: cfg.maintenanceMessage,
    maintenanceStatusNote: cfg.maintenanceStatusNote,
    expectedReopenAt: cfg.expectedReopenAt,
    updatedAt: cfg.updatedAt,
    appName: cfg.appName,
    banner: cfg.banner,
    featureFlags: cfg.featureFlags
  };
}

/**
 * Enforces Maintenance Mode on public API routes.
 * Verified admins bypass maintenance so they can inspect and disable it.
 */
export async function enforceMaintenanceGate(
  request: NextRequest | Request
): Promise<NextResponse | null> {
  const cfg = await getPublicAppConfig();
  if (!cfg.maintenanceMode) return null;

  const { actor } = await resolveActorFromRequest(request);
  if (actor?.isAdmin) return null;

  return NextResponse.json(
    {
      code: "MAINTENANCE_MODE",
      message: cfg.maintenanceMessage,
      headline: cfg.maintenanceHeadline,
      statusNote: cfg.maintenanceStatusNote || undefined,
      expectedReopenAt: cfg.expectedReopenAt,
      error: {
        code: "MAINTENANCE_MODE",
        message: cfg.maintenanceMessage
      }
    },
    {
      status: 503,
      headers: {
        "Cache-Control": "no-store"
      }
    }
  );
}

/**
 * Enforces both Maintenance Mode (503) and the Admin `guestBrowsing` toggle (401)
 * on public catalogue endpoints.
 */
export async function enforceCatalogueAccessGate(
  request: NextRequest | Request
): Promise<NextResponse | null> {
  const maint = await enforceMaintenanceGate(request);
  if (maint) return maint;

  const cfg = await getPublicAppConfig();
  if (cfg.featureFlags.guestBrowsing === false) {
    const { actor } = await resolveActorFromRequest(request);
    if (!actor) {
      return NextResponse.json(
        {
          code: "AUTH_REQUIRED",
          message: "Sign in is required because guest browsing is disabled.",
          error: {
            code: "AUTH_REQUIRED",
            message: "Sign in is required because guest browsing is disabled."
          }
        },
        {
          status: 401,
          headers: {
            "Cache-Control": "no-store"
          }
        }
      );
    }
  }
  return null;
}
