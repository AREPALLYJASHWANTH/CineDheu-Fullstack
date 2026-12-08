import { DEFAULT_NOTIFICATION_PREFERENCES } from "./notification-preferences";

export const API_BASE_URL = (
  process.env.NEXT_PUBLIC_API_BASE_URL || "https://code9xstudio.foxsapp.workers.dev/api/"
).replace(/\/?$/, "/");

export const AI_WORKER_URL =
  process.env.NEXT_PUBLIC_AI_WORKER_URL || "https://cinedheu-ai-worker.foxsapp.workers.dev/ai/chat";

export const TMDB_API_BASE = "https://api.themoviedb.org/3/";
export const TMDB_IMAGE_BASE = "https://image.tmdb.org/t/p/";
export const GITHUB_REPO = process.env.NEXT_PUBLIC_GITHUB_REPO || "code9xrs-hub/CineDheu";
export const GITHUB_RELEASES_URL = `https://api.github.com/repos/${GITHUB_REPO}/releases`;

export const APP_VERSION = "2.0.0";
export const CACHE_TTL_MS = {
  home: 5 * 60 * 1000,
  details: 2 * 60 * 1000,
  episodes: 2 * 60 * 1000,
  streams: 2 * 60 * 1000,
  maintenance: 5 * 1000
} as const;

export const DEFAULT_ALLOWED_DOWNLOAD_HOSTS = [
  "github.com",
  "objects.githubusercontent.com",
  "movielinkbd.com",
  "movielinkbdcdn1.workers.dev"
];

/**
 * Public non-secret Firebase web client configuration (matching existing
 * gen-lang-client-0032748716 deployment). Never put Admin SDK, TMDb, GitHub,
 * AI, or payment secrets here.
 */
export const DEFAULT_FIRESTORE_DATABASE_ID =
  "ai-studio-android-streamfl-4b50c6b6-ffa4-45e7-9a34-e79b01156684";

export const PUBLIC_FIREBASE_CONFIG = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY || "AIzaSyAZylmkGiL8U0NB_8_qUHLvDodSRi_zEDo",
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN || "gen-lang-client-0032748716.firebaseapp.com",
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || "gen-lang-client-0032748716",
  databaseId:
    process.env.NEXT_PUBLIC_FIREBASE_DATABASE_ID ||
    process.env.FIREBASE_DATABASE_ID ||
    DEFAULT_FIRESTORE_DATABASE_ID,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET || "gen-lang-client-0032748716.firebasestorage.app",
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID || "260244591514",
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID || "1:260244591514:web:2a59b0eaa89b973840a023"
} as const;

export const PUBLIC_FIREBASE_VAPID_KEY =
  process.env.NEXT_PUBLIC_FIREBASE_VAPID_KEY ||
  "BN7WZjS0o_iUscWypWvJIu-XtD1RW0NLwXAs_Pz-7LI9V7oEeTOtqiu_SgG0FHaagZd9CooJ61K0IWvpNpVbXwQ";

export const SESSION_COOKIE_NAME = "cinedheu_session";
export const CSRF_COOKIE_NAME = "cinedheu_csrf";

export const AI_KNOWLEDGE_CATEGORIES = [
  { id: "app_overview", label: "App Overview & Features" },
  { id: "catalogue_discovery", label: "Catalogue, Sections & Browse" },
  { id: "movies", label: "Movies & Quality Formats" },
  { id: "series_seasons", label: "Series, Seasons & Episodes" },
  { id: "bengali_natok", label: "Bengali Natok & Bangla Cinema" },
  { id: "anime", label: "Anime & Sub/Dub" },
  { id: "search_tips", label: "Search, Voice Search & Filters" },
  { id: "streaming_player", label: "Video Player (HLS/DASH/MP4)" },
  { id: "subtitles_audio", label: "Subtitles, VTT & Audio Tracks" },
  { id: "downloads_offline", label: "Downloads, MKV & Offline Mode" },
  { id: "watchlist_progress", label: "Watchlist & Continue Watching" },
  { id: "account_auth", label: "Account, Login & Verification" },
  { id: "vip_membership", label: "VIP Plans, Benefits & Access" },
  { id: "vip_payments", label: "VIP Payments & Renewal" },
  { id: "notifications_ota", label: "Notifications & App Updates" },
  { id: "reviews_verdict", label: "Reviews & Community Verdict" },
  { id: "troubleshooting", label: "Playback Errors & Cache" },
  { id: "privacy_legal", label: "Privacy, Security & Policy" },
  { id: "bangla_support", label: "Bengali Language & Bilingual Help" }
] as const;

export const DEFAULT_USER_PREFERENCES = {
  audioLanguage: "auto",
  subtitleLanguage: "off",
  quality: "auto",
  autoplayNext: true,
  subtitleFontScale: 1,
  subtitleColor: "#FFFFFF",
  subtitleBgOpacity: 0.55,
  subtitleEdge: "shadow" as "shadow" | "outline" | "none",
  reduceMotion: false,
  showAdult: false,
  hiddenRecommendationLinks: [] as string[],
  likedRecommendationLinks: [] as string[],
  notificationPreferences: DEFAULT_NOTIFICATION_PREFERENCES,
  watchlistFolders: [] as Array<{ id: string; name: string }>,
  syncSearchHistory: false,
  profileTheme: "obsidian" as "obsidian" | "crimson-gold" | "royal-noir" | "emerald-gold"
};
