# Deployment & Operations Guide

## Environment Variables (`.env`)

| Variable | Purpose |
| :--- | :--- |
| `DATABASE_URL` / `MONGODB_URI` | MongoDB Atlas connection string. |
| `DASHBOARD_USERNAME` | Super Admin username (e.g. `admin`). |
| `DASHBOARD_PASSWORD` | Super Admin password. |
| `AUTH_SECRET` | Secret key used to sign `ozon_session` HMAC-SHA256 cookies. |
| `GROQ_API_KEY` / `GROK_API_KEY` | Optional AI translation fallback keys. |
| `NEXT_PUBLIC_APP_URL` | Optional canonical URL (e.g. `https://ozon.candoramigo.com`) used in invite links. |

> **Note:** Gmail SMTP credentials for Morning Dispatch and Team Invites are configured in `/settings` (stored in MongoDB `app_dispatch_settings`).

---

## CI/CD Pipeline (`.github/workflows/deploy-oracle.yml`)

Every push to `main` triggers **Deploy to Oracle VM**:
1. Checks out `main` on `ubuntu-latest` (Node 20).
2. Runs `npm ci`, `npx prisma generate`, and `npm run build`.
3. SSHs into the Oracle VM (`ORACLE_HOST`, `ORACLE_USER`, `ORACLE_SSH_KEY`), pulls `origin main`, runs `npx prisma generate` if `package*.json` or `prisma/schema.prisma` changed.
4. Syncs `.next/` to `~/Ozon-Dashboard/.next/` via `rsync --delete`.
5. Restarts the app with `pm2 restart ozon-dashboard`.

---

## Local Development & Database Commands

```bash
# Install dependencies
npm install

# Generate Prisma Client after schema changes
npx prisma generate

# Push schema & indexes to MongoDB
npx prisma db push

# Run development server
npm run dev

# Production build & start
npm run build
npm run start
```

---

## Client Handover & Troubleshooting

1. **Adding Team Members:** Go to **System → Team & Access** (`/team`), enter Name + Email, select the store(s) (e.g. `Sunrise Luxury`), keep or customize section permissions, and click **Create Invite**. Either let Gmail SMTP send the email or copy the `/invite/<token>` link.
2. **Tracking Activity:** Go to **System → Audit Logs** (`/audit-logs`) to see who signed in, downloaded Excel/PDFs, moved orders, edited prices/stock, or ran scraping.
3. **Ozon Rate Limits (`429`):** Handled automatically by `ozon-http.js` (`10s → 20s` retry backoff, 2-minute max cooldown). If a large batch of 50+ labels hits a rate limit, wait ~2 minutes and retry.
4. **PM2 Logs on Oracle VM:**
   ```bash
   pm2 logs ozon-dashboard --lines 100
   ```
