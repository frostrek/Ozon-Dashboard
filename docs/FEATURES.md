# Feature List

## 1. Executive Dashboard (`/`)
- **Live KPI Cards:** `Ready to Pack` (`AWAITING_PACKAGING`), `Waiting for Pickup` (`AWAITING_DELIVERY`), `On the Way` (`IN_TRANSIT`), and `Delivered` (`DELIVERED`).
- **Per-Account Breakdown:** Order counts and revenue by store (`Frostrek LLP`, `Sunrise Luxury`, `crecsent`), scoped automatically to the logged-in user's assigned accounts.
- **14-Day Fulfillment Trends Chart & Recent Orders:** Interactive 7-day / 14-day trend visualization and latest orders list.
- **Real-Time Notification Bell:** Top-right bell powered by SSE (`/api/notifications/stream`) with **All / New Orders / Awaiting Shipping** filters, **Mark all read**, and cross-device synced read state in MongoDB.

## 2. Orders & Fulfillment (`/orders`)
- **Multi-Store Sync:** Syncs live orders and custom-window historical orders (`From` / `To` date + IST time, e.g. `10:30 AM → 10:30 AM`) from Ozon Seller API.
- **Multi-SKU Visibility:** Displays primary SKU and all additional SKUs/quantities directly in the Orders table and detail drawer.
- **One-Click Status Movement:** Move orders from `Awaiting Packaging` → `Awaiting Shipping` (`awaiting_deliver`) or `In Transit` with themed confirmation dialogs (`ConfirmDialog`).
- **Document & Label Downloads:**
  - **Shipment Excel (`.xlsx`):** Formatted, translated workbook with USD → INR conversion.
  - **Ozon Product List PDF:** Translated picking list with product thumbnails and quantities.
  - **Manifest PDF:** 1-order-per-page packing manifest with vector Code128 barcodes.
  - **Thermal Labels PDF:** Official 4×6 Ozon shipping labels merged with translated product details & barcodes (auto-packs on Ozon if needed).

## 3. Products & Inventory (`/products`)
- **31,000+ Product Catalog:** True server-side pagination (`25` per page), SSR initial preload, and case-insensitive search across `name`, `sku`, `ozon_id`, and `brand`.
- **Status Tabs:** `All`, `Ready for sale`, `Errors`, `For improvement`, `Inactive`, `Archive`, `Low stock`, `Out of stock` with translated English status badges.
- **Quick Inline Editing:** Edit **Price** and **Stock** directly in the table, syncing immediately to Ozon and recording an audit entry.
- **Ozon Product Sync:** Background `product-sync.js` worker using `1000`-item batches with bounded concurrency (`3`) and 25-minute stale-lock recovery.

## 4. Product Scraping (`/catalog`, `/catalog/new`, `/catalog/scraped`)
- **Amazon → Ozon Pipeline:** Scrape by keyword/category or multi-ASIN batch, apply weight/rating/pricing rules, translate titles, and push to one or all assigned Ozon accounts.
- **Run Monitoring:** Live progress tracking, stop/delete run controls with themed confirmations, and scraped product review.

## 5. Team & Access Control — RBAC (`/team`, `/invite/[token]`)
- **Invite-Only Onboarding:** Super Admin invites team members by email with **Gmail SMTP** delivery + copyable `/invite/<token>` link (7-day expiry).
- **Store & Section Scoping:** Assign specific Ozon accounts (e.g., `Sunrise Luxury` only) and allowed sections (`Orders & Labels`, `Inventory / Products`, `Product Scraping`), or grant `Super Admin`.
- **Live Access Management:** Edit assigned stores/permissions, enable/disable, or remove members at any time.

## 6. Admin-Only Audit Logs (`/audit-logs`)
- **Readable Activity Trail:** Tracks sign-ins, PDF/Excel downloads, order status moves/syncs, inventory price/stock/syncs, scraping runs/imports, and team/RBAC changes.
- **Filtering & Details:** Filter by category (`Download`, `Orders`, `Products`, `Scraping`, `Team & RBAC`, `Sign In`), user, date (`Today`, `Last 7 Days`, `All Time`), or search keyword, with IST timestamps and expandable JSON/IP metadata.

## 7. Automated Morning Dispatch (`/settings`)
- **Scheduled Daily Email:** Configurable IST send time and order cutoff window (e.g. `10:30 AM → 10:30 AM`).
- **Per-Account Verified Pack:** Generates and emails Shipment Excel, Ozon Product List PDF, Manifest PDF, and 4×6 Thermal Labels PDF per active store via Gmail SMTP, with row/page verification and dispatch history logs.
