# System Architecture

## High-Level Overview

```
Browser (React Client Components)
   │
   ├── Edge Middleware (middleware.js)
   │     └── HMAC-SHA256 Session Cookie (ozon_session) + Route-Level RBAC
   │
   ▼
Next.js 14 App Router (Server Components & API Routes)
   ├── lib/rbac.js               ── Account-scoped authorization & DB user re-validation
   ├── lib/orders/               ── Order sync, filtering, Excel & Morning Dispatch
   ├── lib/products/             ── Catalog listing, counts, and Ozon sync
   ├── lib/ozon/                 ── Ozon Seller API client, fbsDocuments, pdfBrowser
   ├── lib/labels/               ── Thermal label PDFs, translation cache
   ├── lib/notifications/        ── Real-time SSE stream & cross-device read state
   ├── lib/audit/                ── Non-blocking ActivityAuditLog recorder
   │
   ├──► MongoDB Atlas (via Prisma ORM + native mongodb driver)
   ├──► Ozon Seller API (api-seller.ozon.ru via ozon-http.js)
   ├──► Gmail SMTP (nodemailer on smtp.gmail.com:465)
   └──► Background Runners (product-sync.js, catalog-runner.js + safe-pipeline/)
```

## Core Architectural Patterns

### 1. Authentication & Account-Scoped RBAC
- **Edge Verification (`middleware.js`, `lib/auth.js`):** Every request checks the `ozon_session` cookie signed with `AUTH_SECRET` (HMAC-SHA256 via Web Crypto). Non-admin users are blocked at the Edge from `/team`, `/audit-logs`, `/accounts`, `/settings`, and any section outside their `permissions` array (`orders`, `products`, `scraping`).
- **Server-Side Enforcement (`lib/rbac.js`):**
  - `getServerSession()` re-validates invited `User` records against MongoDB (`active`, `account_ids`, `permissions`) so disabling or editing a user takes effect immediately.
  - `resolveAccountScope(session, requestedAccount)` restricts all queries and mutations to `session.allowedAccountIds` (e.g., a manager assigned only **Sunrise Luxury** receives `403 Forbidden` if they request another store).
- **Super Admin:** Configured via `.env` (`DASHBOARD_USERNAME` / `DASHBOARD_PASSWORD`) with full access across all stores, Team & Access, Audit Logs, Accounts, and Settings.

### 2. Ozon API Rate-Limiting & Resilience (`ozon-http.js`)
- Requests to `api-seller.ozon.ru` are paced per `Client-Id` (`GAP_MS = 2000ms` via `runs/.ozon-rate.lock`).
- On transient `HTTP 429` (rate limit), `ozonPost` backs off (`10s → 20s`) and retries automatically.
- If `429` persists after retries, a **2-minute cooldown** (`BLOCK_MS = 2 * 60 * 1000`) is recorded in `runs/.ozon-blocks.json`.
- `502`/`503`/`504` and transient socket errors also retry with backoff.

### 3. Real-Time Notifications (`SSE`)
- `OrderStatusHistory` (indexed on `(status, changed_at DESC)`) records new `AWAITING_PACKAGING` orders and moves to `AWAITING_DELIVERY`.
- `/api/notifications/stream` keeps an SSE connection open, checks the 1-document index cursor every 4 seconds, and pushes `update` events only when a new order event arrives.
- Read state (`last_notif_seen_at`) is persisted per user in MongoDB (`User` model or `app_user_prefs` for `.env` Super Admin).

### 4. PDF & Translation Pipeline
- **Manifest PDF (`03-generate.js`) & Product List PDF (`lib/ozon/fbsDocuments.js`):** Render HTML templates through a shared, idle-timed Chromium instance (`lib/ozon/pdfBrowser.js`, 90s PDF timeout, `chunkSize = 15` for manifests) with a 400-entry in-memory thumbnail cache (`IMAGE_DATA_CACHE`).
- **Thermal Labels PDF (`lib/labels/thermalOrderService.js`):** Fetches official Ozon labels and merges vector barcodes + translated item details via `pdf-lib`.
- **Translation (`lib/labels/utils/translate.js`):** Uses a 3-tier cache (L1 in-memory `Map` → L2 persistent MongoDB `app_translation_cache` → L3 Google/Groq/Grok fallback).

### 5. Directory Structure
```text
├── app/
│   ├── api/                 # Route handlers (auth, orders, products, labels, notifications, team, audit-logs, catalog)
│   ├── audit-logs/          # Admin-only Activity Audit Logs UI
│   ├── accounts/            # Seller account management
│   ├── catalog/             # Product scraping runs & scraped catalog UI
│   ├── components/          # Shared UI (NotificationBell, ConfirmDialog, ListPager, TypeSelect)
│   ├── invite/[token]/      # Public invite acceptance & password setup
│   ├── orders/              # Orders fulfillment table & exports
│   ├── products/            # 31k+ product catalog & quick edit
│   ├── settings/            # Morning Dispatch schedule & Gmail SMTP config
│   └── team/                # Admin-only Team & Access management
├── lib/                     # Server business logic (auth, rbac, audit, orders, products, ozon, labels, team)
├── prisma/schema.prisma     # MongoDB schema & indexes
├── safe-pipeline/           # Scraper & Ozon product import modules
├── 03-generate.js           # Manifest PDF renderer
├── ozon-http.js             # Paced Ozon Seller API HTTP client
├── product-sync.js          # Background Ozon product catalog sync
└── catalog-runner.js        # Background scraping job runner
```
