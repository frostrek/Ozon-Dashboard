# API & Database Schema Reference

## MongoDB / Prisma Models (`prisma/schema.prisma`)

| Model | Purpose | Key Indexes |
| :--- | :--- | :--- |
| `Account` | Ozon Seller accounts (`client_id`, `api_key`, `active`). | `client_id` (unique) |
| `Order` | Synced Ozon postings (`posting_number`, `status`, `raw_json`, `original_price`). | `(account_id, posting_number)` unique, `(status, created_at DESC)`, `(account_id, status)` |
| `OrderStatusHistory` | Order creation & status transitions (powers real-time notifications). | `(status, changed_at DESC)`, `(changed_at DESC)` |
| `Product` | Synced Ozon products (`ozon_id`, `sku`, `price`, `stock`, `status`, `content_rating`). | `(account_id, ozon_id)` unique, `sku`, `(account_id, status, ozon_created_at DESC)` |
| `User` | Invited team members (`email`, `password_hash`, `role`, `active`, `account_ids`, `permissions`, `last_notif_seen_at`). | `email` (unique) |
| `UserInvite` | Pending/accepted 7-day invite tokens (`token_hash`, `email`, `account_ids`, `permissions`). | `token_hash` (unique), `email` |
| `ActivityAuditLog` | Readable platform audit trail (`actor_*`, `category`, `action`, `summary`, `account_name`, `metadata_json`). | `(created_at DESC)`, `(category, created_at DESC)`, `(actor_email, created_at DESC)` |

Additional MongoDB collections accessed via the native driver:
- `app_dispatch_settings` / `app_dispatch_logs` — Morning Dispatch schedule, Gmail SMTP credentials, and run history.
- `app_translation_cache` — Persistent SHA-256 keyed Russian → English translation cache.
- `app_user_prefs` — Cross-device notification read state for the `.env` Super Admin.
- `catalog_products` — Scraped product catalog.

---

## Active API Routes

### Authentication & Team
- `POST /api/auth/login` — Sign in (`.env` Super Admin or MongoDB `User`).
- `POST /api/auth/logout` — Clear `ozon_session` cookie.
- `GET /api/auth/invite/[token]` · `POST /api/auth/invite/[token]` — Validate or accept an invite and set password.
- `GET /api/team` — List users, pending invites, and active accounts (`SUPER_ADMIN`).
- `POST /api/team/invite` · `DELETE /api/team/invite?id=` — Create/send or revoke an invite (`SUPER_ADMIN`).
- `PATCH /api/team/[id]` · `DELETE /api/team/[id]` — Update member access/status or remove member (`SUPER_ADMIN`).

### Orders, Labels & Notifications
- `GET /api/orders` · `GET /api/orders/counts` — Paginated, account-scoped orders and status counts.
- `GET /api/orders/sync` · `POST /api/orders/sync` — Sync current or historical orders from Ozon.
- `POST /api/orders/status` — Update posting status on Ozon (`awaiting_deliver`, `delivering`, `delivered`, `cancelled`).
- `POST /api/orders/excel` — Export selected or filtered orders to `.xlsx`.
- `POST /api/orders/pdf` — Generate `thermal` (4×6) or `manifest` PDFs.
- `POST /api/labels/documents` — Generate Ozon `product` list PDF or fetch official `shipping` labels.
- `GET /api/notifications` · `GET /api/notifications/stream` · `POST /api/notifications/read` — Real-time SSE notifications and cross-device read state.

### Products & Scraping
- `GET /api/products` · `GET /api/products/counts` — Paginated, account-scoped product catalog and tab counts.
- `GET /api/products/sync` · `POST /api/products/sync` — Background Ozon product sync.
- `POST /api/products/price` · `POST /api/products/stock` — Quick inline price/stock update on Ozon + DB.
- `GET /api/catalog-jobs` · `POST /api/catalog-jobs` — List or start scraping runs.
- `POST /api/catalog/scraped/import` — Import a scraped ASIN into an assigned Ozon account.

### Admin & System
- `GET /api/audit-logs` — Filtered, paginated activity audit logs (`SUPER_ADMIN`).
- `GET /api/settings` · `POST /api/settings` · `POST /api/orders/dispatch` — Morning Dispatch settings & manual trigger (`SUPER_ADMIN`).
- `GET /api/health` — Health check endpoint.
