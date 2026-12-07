# CineDheu Web — Verification & Audit Report

- **Audit Date**: 2026-12-07
- **Project Location**: `/data/user/0/ai.antigem/files/home/storage/shared/Venter/HopWeb/Projects/cinedheu-web`
- **Execution / Build Mirror (Android Termux FUSE workaround)**: `/data/user/0/ai.antigem/files/home/.cinedheu-exec`
- **Legacy Preservation**: Existing Single-HTML files under `../M2PRO /` (`index.html`, `cinedheu.html`, `cinedheu-firebase.html`, `cinedheu-firebase-deploy/`, `project.forgeapk.json`) remain untouched.
- **Audit Standard**: Only observed automated tests, build runs, live HTTP requests, and `browser_mcp` UI inspections are marked `PASS`. Capabilities requiring unprovided server secrets or missing local tools (`FIREBASE_ADMIN_*`, `TMDB_API_KEY`, `ZAPUPI_API_KEY`, `STRIPE_*`, `NEXT_PUBLIC_FIREBASE_VAPID_KEY`, `firebase-tools` emulator, Playwright Chromium binary, or Cloudflare Worker upstream modification) are reported accurately as `BLOCKED`.

---

## 1. Executive Summary

The combined **CineDheu** Next.js 15+ (`15.5.29`) App Router + TypeScript + Tailwind CSS + Firebase application uniting **User Panel (`/`)**, **Auth (`/(auth)`)**, **Protected Admin Dashboard (`/admin`)**, and **VIP Membership System (`/vip` + `/admin/vip`)** is built, typechecked, compiled, unit/integration-tested, and verified live in `browser_mcp`.

- **TypeScript (`./node_modules/.bin/tsc --noEmit`)**: `PASS` (exit code 0, zero type errors)
- **Next.js Production Build (`./node_modules/.bin/next build`)**: `PASS` (exit code 0, `Generating static pages (48/48)`, 52 dynamic API routes (26 `/api/admin/*` + 26 public/user/webhook routes) + 34.2 kB Middleware built cleanly)
- **Vitest Automated Suite (`./node_modules/.bin/vitest run`)**: `5 passed (5)` test files, `20 passed | 1 skipped (21)` tests (the 1 skipped test is `describe.skipIf(!emulatorHost)` for live Firestore Emulator because `firebase-tools` is not installed locally; static rules invariant assertions in the same file passed).
- **Live Server & Browser (`browser_mcp`) Verification**:
  - Public APIs (`/api/health`, `/api/app/status`, `/api/catalogue/home`, `/api/catalogue/search`, `/api/catalogue/details`, `/api/catalogue/streams`, `/api/releases`, `/api/ai/chat`, `/api/user/vip/plans` returning `INR` prices & `zapupi`/`stripe` readiness) verified `200 OK` against live upstream workers.
  - Admin & VIP Claim Guards (`/api/admin/dashboard`, `/api/admin/vip/gateways`, `/api/admin/vip/redeem-codes`, `/api/user/vip/redeem`) verified `401 UNAUTHENTICATED` unauthenticated.
  - Missing-secret server proxies (`/api/tmdb?query=Inception`, `/api/webhooks/payments/stripe`, `/api/webhooks/payments/zapupi`) returned honest `503` responses with zero fake data.
  - Browser WebView verification confirmed desktop & mobile layouts on `/`, `/browse?ott=netflix`, `/search?q=dunki`, `/details`, `/watch` (real HTML5 video stream loaded & played `Dunki (2023)` reaching `21s` / `2:40:01` duration with zero console errors), `/vip` (INR currency `₹99`–`₹2699`, ZapUPI + Stripe status badges, VIP Redeem Code form), `/admin` auth gate, and `Dheu AI` modal.

---

## 2. Complete Feature Audit Matrix

| Feature | Panel | Backend / Logic Check | UI / Browser Check | Evidence Summary | Final Status |
|---|---|---|---|---|---|
| Legacy Single-HTML Preservation (`M2PRO /`) | Legacy | Untouched | N/A | Files in `../M2PRO /` verified intact | **PASS** |
| Health & Public Status APIs (`/api/health`, `/api/app/status`) | Shared | Live `200 OK` | Loaded cleanly | `serverTime` UTC ISO + config status returned | **PASS** |
| Home Hero & Catalogue Sections (`/`, `/api/catalogue/home`) | User | Live `200 OK` | `browser_mcp` desktop | 12 upstream sections, deduplicated posters, OTT/Genre/Language pills rendered | **PASS** |
| Browse Catalogue & Filters (`/browse`) | User | Uses `/api/catalogue/home` | `browser_mcp` mobile | Netflix filter rendered 30 titles, All/Movies/Series/VIP Only/Free chips + sort | **PASS** |
| Search & Clear/Voice Controls (`/search`, `/api/catalogue/search`) | User | Live `200 OK` | `browser_mcp` desktop | Query `dunki` returned 2 live matches (`Dunki (2023)`, `Dunkirk (2017)`) | **PASS** |
| Title Details & Stills (`/details`, `/api/catalogue/details`) | User | Live `200 OK` | `browser_mcp` mobile | `Dunki (2023)` metadata, rating badge, Watch/Watchlist/Trailer/Download/Share buttons rendered | **PASS** |
| TMDb Metadata Enrichment (`/api/tmdb`) | User | `503 BLOCKED` cleanly | Graceful omission | Returns `{ status: "BLOCKED" }` without `TMDB_API_KEY`; never fabricates metadata | **BLOCKED** |
| Video Player & Multi-Server Playback (`/watch`, `/api/catalogue/streams`) | User | Live `200 OK` (7 streams, 3 subs, 6 downloads) | `browser_mcp` WebView | Played `Dunki (2023)` real MP4 stream (`0:04 -> 0:21` of `2:40:01`) with seek/skip/speed/subtitle/server controls & 0 console errors | **PASS** |
| Subtitle Proxy & Normalization (`/api/catalogue/subtitles`) | User | Normalized `.vtt`/`.srt` | Built & bundled | Streams API normalized 3 external subtitle tracks cleanly | **PASS** |
| Dheu AI Assistant (`DheuAiModal`, `/api/ai/chat`) | User | Live `200 OK` | `browser_mcp` modal | Bilingual EN/BN worker returned real AI recommendation; modal opened cleanly | **PASS** |
| Watchlist & Continue Watching (Guest Local + Signed-In Sync) | User | Built (`/api/user/sync`) | UI actions rendered | Local store + Firestore `/users/{uid}/watchlist` & `/progress` wired; live cloud write untested without Admin/User credentials | **PASS** (Local) / **BLOCKED** (Live Firebase Auth test) |
| Releases Info (`/api/releases`) | Shared | Live `200 OK` (`v1.0.6`) | Built in `/admin/releases` | Live GitHub release metadata & SHA-256 asset fetched from upstream | **PASS** |
| Firebase Email/Google Auth & Session Cookies (`/login`, `/register`, `/forgot-password`, `/api/auth/session`) | Auth | Code built + CSP/CSRF wired | `/admin` & AuthModal checked | Auth flows require live Firebase Auth credentials + Google Sign-In Console activation | **BLOCKED** |
| Push Notifications Token Registration (`/api/user/devices`) & Service Worker | User | Built (`/public/firebase-messaging-sw.js`) | Notifications bell present | Live FCM registration requires `NEXT_PUBLIC_FIREBASE_VAPID_KEY` & `FIREBASE_ADMIN_*` | **BLOCKED** |
| Reviews Read/Moderation & Submission (`/api/user/reviews`, `/api/admin/reviews`) | User & Admin | Zod validated + built | Button rendered on `/details` | Live submission/approval requires live Firebase Admin SDK credentials | **BLOCKED** |
| VIP Public Pricing (`INR`) & Status Page (`/vip`, `/api/user/vip/plans`) | VIP | Live `200 OK` (`INR 99–2699`, ZapUPI + Stripe status) | `browser_mcp` mobile & desktop | Displayed 5 INR plans (`₹99`–`₹2699`), ZapUPI/Stripe readiness badges, Redeem Code card; no fake purchase flows | **PASS** |
| Admin Custom VIP Plans CRUD (`/admin/vip`, `/api/admin/vip/plans`) | Admin & VIP | `GET`/`POST`/`PATCH`/`DELETE` built (`401`/`403` enforced) | Built in Admin Plans tab | Supports custom plan creation, benefits flags, INR/custom currency, edit, hide, delete, and seed defaults; live Firestore write needs Admin SDK | **BLOCKED** (Needs Live Admin SDK) |
| VIP Redeem Codes (`/api/admin/vip/redeem-codes`, `/api/user/vip/redeem`, `redeemVipCodeTransaction`) | VIP & Admin | Vitest `passed` (`TWOVIP-2026` 2-user limit, duplicate/expired/disabled rejection); Live `401` guarded | UI on `/vip` & `/admin/vip` | Server-only `vipRedeemCodes` rule (`allow read, write: if false`); atomic duration/maxUses/expiry validation verified in Vitest | **PASS** (Logic & Rules) / **BLOCKED** (Live Firebase Auth) |
| VIP Server-Time Entitlement Evaluation (`evaluateMembershipStatus`, `computeMembershipWindow`, `runVipExpirySweep`) | VIP | Vitest `7 passed` | N/A | Active/expired/suspended/revoked evaluation, `extend_from_current` vs `start_from_now`, expiry sweep, redeem codes & 3-day reminder verified | **PASS** |
| VIP Content Gating (`/api/catalogue/streams` + `checkContentEntitlement`) | VIP | Vitest `passed` (`401`/`403`/`200`) | Browse VIP chip built | Title, season, episode, and VIP category gates tested; direct third-party worker calls remain unprotected unless Cloudflare Worker enforces shared gateway secret | **PASS** (Next.js App) / **BLOCKED** (External Worker Gateway) |
| VIP Payment Webhooks & Gateways (`ZapUPI`, `Stripe`, `SSLCommerz`, `bKash`, `/api/admin/vip/gateways`, `/api/webhooks/payments/[provider]`) | VIP & Admin | Vitest `4 passed` (`ZapUpiPaymentAdapter` `create-order` + `order-status` server verification, underpayment rejection, Stripe HMAC, SSLCommerz MD5, atomic tx) | `API Key Needed` badges on `/vip`; Gateway config card in `/admin/vip` | Gateway keys stored server-only in `privateServerConfig/paymentGateways` (`allow read, write: if false`); live checkout blocked until keys provided | **BLOCKED** (Live Checkout) / **PASS** (Adapters, Spoof Protection & Admin Config API) |
| Admin Dashboard Gate (`/admin`) & Role Enforcement (`/api/admin/*`) | Admin | Vitest `passed` (`401`/`403`) + Live `401` | `browser_mcp` desktop | Unauthenticated visitors see login card only; non-admins blocked at server with `403` | **PASS** |
| Admin Sections (`/admin/catalogue`, `sections`, `platforms`, `streams`, `releases`, `ai`, `users`, `reviews`, `broadcasts`, `vip`, `settings`, `audit`) | Admin | Built & compiled in `next build` (all 12 routes + 26 admin APIs) | `/admin` gate tested live | Live authenticated Admin CRUD execution requires `FIREBASE_ADMIN_*` & bootstrapped admin account | **BLOCKED** (Needs Live Admin Credentials) |
| Broadcast Idempotency & HTTPS Download Allowlist (`validateAllowedDownloadUrl`, `publishBroadcastById`) | Admin | Vitest `passed` (`schemas-and-utils`) | Composer modal built | Non-HTTPS and non-allowlisted hosts rejected; deterministic notification ID prevents duplicates | **PASS** |
| Maintenance Mode (`/api/app/status`, `/api/admin/settings`, `enforceMaintenanceGate`) | Admin & User | Vitest `passed` (`503 MAINTENANCE_MODE` + admin bypass) | Live Preview modal built | Guest/user stream calls return `503 MAINTENANCE_MODE` while admin token bypasses cleanly | **PASS** |
| Firestore Security Rules (`firestore.rules`) | Security | Vitest static checks `passed`; Emulator test `skipped` | N/A | Rules block direct client elevation of `role`, `accountStatus`, `vip*`, and client reads/writes on `vipRedeemCodes` & `privateServerConfig` and writes on `vipMemberships`/`vipPayments`/`vipWebhookEvents`/`broadcasts`/`vipAudit`; live emulator execution blocked because `firebase-tools` is absent | **BLOCKED** (Emulator CLI Absent) |
| Playwright E2E Suite (`tests/e2e/cinedheu.spec.ts`) | QA | Script written | Replaced by `browser_mcp` live audit | `ms-playwright` Chromium binary not installed in Termux cache | **BLOCKED** |

---

## 3. Security Verification Summary

1. **Zero Client-Side Secrets**: Inspected `.env.example`, `src/lib/constants.ts`, and `src/lib/firebase/client.ts`. Only public Firebase Web SDK configuration (`PUBLIC_FIREBASE_CONFIG`), public `API_BASE_URL`, and public `AI_WORKER_URL` exist on the client. `TMDB_API_KEY`, `FIREBASE_ADMIN_*`, `GITHUB_TOKEN`, `SESSION_COOKIE_SECRET`, `CRON_SECRET`, and Stripe/SSLCommerz/bKash secrets are server-only environment variables (`process.env.*` outside `NEXT_PUBLIC_*`).
2. **Server-Side Authorization & Revocation**: `requireAdmin` and `requireUser` in `src/lib/auth/server.ts` call `verifyIdToken(token, true)` / `verifySessionCookie(cookie, true)` (`checkRevoked = true`) and enforce CSRF double-submit cookies when authenticating via session cookie. Verified in `tests/integration/api-security-and-workflows.test.ts` (`401` unauthenticated, `403` non-admin, `403` self-role escalation attempt).
3. **Hardened Response Headers (`next.config.ts`)**: Live `curl -sI http://127.0.0.1:3000/admin` confirmed `x-content-type-options: nosniff`, `x-frame-options: DENY`, `referrer-policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `Strict-Transport-Security`, and `Content-Security-Policy` headers on responses.
4. **Service Worker Hygiene (`public/sw.js`)**: Configured never to cache video streams/segments (`r2.cloudflarestorage.com`, `.m3u8`, `.mp4`, `.ts`) or privileged/VIP APIs (`/api/admin/`, `/api/user/`, `/api/webhooks/`).
5. **VIP Payment Tamper Resistance**: Prices and durations are read strictly from server `vipPlans` documents; client-supplied price/duration/status fields are ignored. Webhook signatures (`Stripe-Signature` HMAC-SHA256 + timestamp window, `SSLCommerz` MD5 `verify_sign`) are verified before any membership mutation, and processed inside `db.runTransaction` with `vipWebhookEvents/{eventId}` deduplication.

---

## 4. Known Blockers & Deployment Actions Needed

| Blocker | Impact | Required Owner Action |
|---|---|---|
| Missing `FIREBASE_ADMIN_PROJECT_ID`, `FIREBASE_ADMIN_CLIENT_EMAIL`, `FIREBASE_ADMIN_PRIVATE_KEY` | Live Admin writes, cookie sessions, server-side user sync, push fan-out, and VIP database writes return `503 FIREBASE_ADMIN_NOT_CONFIGURED` | Generate Firebase Service Account key JSON in GCP/Firebase Console, add to `.env.local`, and run `node scripts/bootstrap-admin.mjs --email=<owner-email>` |
| Missing `TMDB_API_KEY` | `/api/tmdb` returns `503 BLOCKED` | Add TMDb API v3 key to `.env.local` (`TMDB_API_KEY=...`) |
| Missing `NEXT_PUBLIC_FIREBASE_VAPID_KEY` & FCM Push Providers | Browser push registration skipped | Copy Web Push certificate key pair from Firebase Console -> Cloud Messaging |
| Missing Payment Merchant Credentials (`ZAPUPI_API_KEY`, `STRIPE_*`) | Live VIP checkout disabled (`API Key Needed` shown on `/vip`); admins can still manually grant VIP or issue Redeem Codes once Admin SDK is configured | Add ZapUPI `zap_key` or Stripe keys in Admin -> VIP -> Gateways (or `.env.local`) and configure webhook URL `/api/webhooks/payments/{provider}` |
| External Cloudflare Worker Direct Bypass | Third-party clients calling `code9xstudio.foxsapp.workers.dev` directly bypass Next.js Maintenance Mode and VIP checks | Protect external Worker behind `X-CineDheu-Gateway` secret or mirror `appConfig/public` & `vipMemberships` enforcement inside Worker |
| `firebase-tools` & Playwright Chromium absent on Termux | Live local Firestore Emulator & headless Chromium suite cannot execute locally | Run `firebase emulators:exec --only firestore "pnpm test:rules"` and `pnpm exec playwright test` in standard Linux CI |

---

## 5. Observed Verification Run Outputs (Final Pass)

- **Vitest (`./node_modules/.bin/vitest run`)**:
  - `tests/rules/firestore.rules.test.ts` (2 tests | 1 skipped)
  - `tests/unit/schemas-and-utils.test.ts` (4 tests passed)
  - `tests/unit/vip-entitlements.test.ts` (7 tests passed)
  - `tests/unit/payment-adapters.test.ts` (4 tests passed)
  - `tests/integration/api-security-and-workflows.test.ts` (4 tests passed)
  - Total: **Test Files 5 passed (5) | Tests 20 passed, 1 skipped (21)**
- **TypeScript (`./node_modules/.bin/tsc --noEmit`)**: Exit code `0`
- **Production Build (`./node_modules/.bin/next build`)**: Exit code `0`, `Generating static pages (48/48)`, `Compiled successfully`.
