# CineDheu Web — Combined User Panel, Admin Dashboard & VIP Membership System

Production Next.js 15+ App Router + TypeScript + Tailwind CSS + Firebase application uniting:
1. **User Panel (`/`)**: Home discovery, OTT/genre/language browse, search, details + TMDb server enrichment, HLS/MP4 video streaming player, encrypted/server-synced watchlist & continue watching history, community reviews, Dheu AI assistant, notifications inbox, followed-series new-episode alerts (`/following`), title-request & stream-report tracking (`/requests`), account & device management, and VIP upgrade/status (`/vip`).
2. **Admin Dashboard (`/admin`)**: Overview analytics, catalogue visibility & VIP access tagging (`/admin/catalogue`), section/OTT/genre/language ordering (`/admin/sections`, `/admin/platforms`), stream health probing (`/admin/streams`), GitHub Releases tracking (`/admin/releases`), Dheu AI knowledge base & logs (`/admin/ai`), user & two-role (`user`/`admin`) claim management (`/admin/users`), review moderation (`/admin/reviews`), idempotent push+inbox broadcasts (`/admin/broadcasts`), full VIP membership/plan/payment console (`/admin/vip`), Maintenance Mode & feature flags (`/admin/settings`), and immutable audit logs (`/admin/audit`).

> **Note on Legacy Files**: The existing Single-HTML files under `../M2PRO /` (`index.html`, `cinedheu.html`, `cinedheu-firebase.html`, `cinedheu-firebase-deploy/`) remain completely untouched alongside this `cinedheu-web/` workspace.

---

## 1. Environment Configuration

Copy `.env.example` to `.env.local` and supply the required values:

```bash
cp .env.example .env.local
```

### Public Client Variables (`NEXT_PUBLIC_*`)
- `NEXT_PUBLIC_API_BASE_URL` (default: `https://code9xstudio.foxsapp.workers.dev/api/`)
- `NEXT_PUBLIC_AI_WORKER_URL` (default: `https://cinedheu-ai-worker.foxsapp.workers.dev/ai/chat`)
- `NEXT_PUBLIC_GITHUB_REPO` (default: `code9xrs-hub/CineDheu`)
- `NEXT_PUBLIC_APP_URL` (e.g., `https://your-domain.com` or `http://localhost:3000`)
- `NEXT_PUBLIC_FIREBASE_*`: Firebase Web SDK config + Web Push `NEXT_PUBLIC_FIREBASE_VAPID_KEY` + optional `NEXT_PUBLIC_FIREBASE_APP_CHECK_SITE_KEY`.

### Server-Only Secrets (NEVER prefix with `NEXT_PUBLIC_*`)
- **Firebase Admin SDK**: `FIREBASE_SERVICE_ACCOUNT_JSON` (recommended single raw or base64 JSON env var) OR `FIREBASE_ADMIN_PROJECT_ID`, `FIREBASE_ADMIN_CLIENT_EMAIL`, `FIREBASE_ADMIN_PRIVATE_KEY` (and optional `FIREBASE_DATABASE_ID` / `NEXT_PUBLIC_FIREBASE_DATABASE_ID` for named Firestore databases)
- **TMDb Metadata Proxy**: `TMDB_API_KEY` (server-side proxy only at `GET /api/tmdb`)
- **GitHub API Rate-Limit Token (optional)**: `GITHUB_TOKEN`
- **Session / Cron / Gateway Secrets**: `SESSION_COOKIE_SECRET`, `CRON_SECRET`, `UPSTREAM_GATEWAY_SECRET`
- **VIP Payment Gateways** (configure only the provider(s) you enable; default currency **INR**):
  - **ZapUPI (INR / UPI)**: `ZAPUPI_API_KEY`, optional `ZAPUPI_WEBHOOK_SECRET` (can also be configured directly by an Admin in `/admin/vip` -> **Gateways**, stored server-only in `privateServerConfig/paymentGateways`)
  - **Stripe**: `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` (also configurable by Admin in `/admin/vip` -> **Gateways**)
  - **Optional Regional Adapters**: `SSLCOMMERZ_*`, `BKASH_*`

---

## 2. Firebase Console & First Admin Bootstrap

1. In **Firebase Console → Authentication → Sign-in method**, enable:
   - **Email/Password**
   - **Google** (add authorized web domain)
2. Create an initial user account via Authentication (or `/register`).
3. Deploy Firestore rules & composite indexes:
   ```bash
   firebase deploy --only firestore:rules,firestore:indexes
   ```
4. Bootstrap the first `admin` using the server Admin SDK script (do NOT trust client `users/{uid}.role` writes):
   ```bash
   node scripts/bootstrap-admin.mjs --email=owner@example.com
   # or by UID:
   node scripts/bootstrap-admin.mjs --uid=FIREBASE_UID
   ```
   This sets `{ role: "admin" }` custom claims via `admin.auth().setCustomUserClaims(...)`, updates `/users/{uid}`, revokes refresh tokens so the new claim takes effect on next sign-in, and records an entry in `admin_audit_logs`.
5. Deploy scheduled Firebase Cloud Functions (optional hourly VIP expiry sweep) under `functions/`:
   ```bash
   firebase deploy --only functions
   ```
   Alternatively, invoke `POST /api/admin/vip/expire-run` manually from `/admin/vip` or via an external scheduler with `Authorization: Bearer $CRON_SECRET` (`POST` header support can be added or called by an admin session).
6. Scheduled broadcasts publish automatically through the Vercel cron in `vercel.json`:
   - `GET /api/cron/publish-scheduled-broadcasts` runs every 5 minutes and fans out any `scheduled` broadcast whose `scheduledFor` time has passed (up to 5 per run, oldest first).
   - It requires `Authorization: Bearer $CRON_SECRET` and the Firebase Admin SDK credentials. Vercel adds the bearer header automatically when `CRON_SECRET` is set in the project environment.
   - Publishing is idempotent: a duplicate cron invocation cannot fan out the same broadcast twice, and failures are recorded on the broadcast with a `failed` status for a manual retry.

---

## 3. Running Locally

### Standard Linux / macOS / CI
```bash
pnpm install
pnpm dev          # Development server on http://localhost:3000
pnpm build && pnpm start
```

### Android / Termux Note (FUSE Filesystem Constraint)
If the repository resides under `/storage/emulated/0` (Android FUSE, `noexec` + symlinks disallowed), `node_modules/.bin/*` cannot execute directly on `/storage/emulated/0`. Install `node_modules` and run builds/tests in `$HOME/.cinedheu-exec` (`f2fs`), syncing source files excluding `node_modules` and `.next`:
```bash
rsync -a --delete --exclude node_modules --exclude .next ./ "$HOME/.cinedheu-exec/"
cd "$HOME/.cinedheu-exec"
pnpm install
./node_modules/.bin/tsc --noEmit
./node_modules/.bin/vitest run
./node_modules/.bin/next build
```

---

## 4. External Worker Gateway Notes (Cloudflare Workers)

Public requests proxied through Next.js (`/api/catalogue/*`, `/api/ai/chat`) enforce **Maintenance Mode**, **rate limiting**, and **server-side VIP entitlement gating** before fetching from `code9xstudio.foxsapp.workers.dev`.

To also block **direct calls from third-party clients or the Android app** bypassing Next.js when Maintenance Mode is enabled or for VIP-only streams:
1. Enforce a shared gateway header (`X-CineDheu-Gateway: $UPSTREAM_GATEWAY_SECRET`) or Firebase ID Token check inside the Cloudflare Worker itself.
2. Read the cached `app_config/public` document or mirror maintenance/VIP policy state into Cloudflare KV whenever `/api/admin/settings` or `/api/admin/catalogue` updates it.

---

## 5. Payment Webhooks & VIP Redeem Codes

Configure your payment provider webhook URL to point to:
- **ZapUPI (`pay.zapupi.com`)**: `https://<your-domain>/api/webhooks/payments/zapupi` (server double-confirms via `POST https://pay.zapupi.com/api/order-status` + amount check before unlocking VIP)
- **Stripe**: `https://<your-domain>/api/webhooks/payments/stripe` (verifies `Stripe-Signature` HMAC-SHA256 + timestamp tolerance)
- **SSLCommerz IPN**: `https://<your-domain>/api/webhooks/payments/sslcommerz` (verifies `verify_sign` MD5 hash + store validator API)
- **bKash**: `https://<your-domain>/api/webhooks/payments/bkash` (verifies `X-Bkash-Signature` + Query Payment API)

Frontend return callbacks (`/vip?payment=success`) NEVER unlock VIP directly; `/api/user/vip/payments/verify` strictly re-queries the authoritative payment adapter/server state.

### VIP Redeem Codes & Custom Plans
- Admins create custom INR plans (`/admin/vip` -> **Plans**) and single or multi-user redeem codes (`/admin/vip` -> **Redeem Codes**) with explicit VIP duration (days), max uses (`1`, `2`, or `N`), and optional code expiration date.
- `vipRedeemCodes` and `privateServerConfig` collections block all direct Firestore client reads & writes (`allow read, write: if false`). Users claim codes solely via `POST /api/user/vip/redeem`.
