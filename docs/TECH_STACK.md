# Tech Stack

## Core Application
- **Framework:** Next.js `14.2.29` (App Router, Server Components, Route Handlers, Edge Middleware)
- **UI Library:** React `18` (`rc-pagination` `5.1.0` for server-side pagination)
- **Runtime:** Node.js `20+` (and `bun` for `catalog-runner.js` / `product-sync.js` background workers)

## Database & ORM
- **Database:** MongoDB Atlas
- **ORM:** Prisma `5.22.0` (`@prisma/client`) + native `mongodb` `6.21.0` driver (for `app_dispatch_settings`, `app_dispatch_logs`, `app_translation_cache`, `app_user_prefs`, and `catalog_products`)

## Document Generation & Data Processing
- **Excel Export:** `exceljs` `4.4.0`
- **PDF Merging & Vector Barcodes:** `pdf-lib` `1.17.1`, `bwip-js` `4.11.4`
- **HTML-to-PDF Rendering:** `puppeteer` `25.1.0` / `puppeteer-core` `24.37.5` / `@sparticuz/chromium` `143.0.4` + `handlebars` `4.7.8`

## Email, Translation & Scraping
- **Email Transport:** `nodemailer` `10.6.5` (Gmail SMTP on `smtp.gmail.com:465`)
- **Translation:** `translate-google` + Google Dict API + optional Groq (`GROQ_API_KEY`) / Grok (`GROK_API_KEY`) fallbacks
- **Scraping & Image Rendering:** `safe-pipeline/` modules + `playwright-core` `1.60.0`

## Infrastructure & Deployment
- **Hosting:** Oracle Cloud VM (Ubuntu, PM2 process manager `ozon-dashboard`)
- **CI/CD:** GitHub Actions (`.github/workflows/deploy-oracle.yml`) — builds `.next/` on GitHub Runner, syncs via `rsync` over SSH, runs `npx prisma generate` on schema/lock changes, and restarts PM2.
