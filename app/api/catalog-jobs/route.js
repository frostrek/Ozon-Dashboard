import { randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import { prisma } from '../../../lib/prisma';
import { listCatalogRuns } from '../../../lib/catalog/listRuns';
import { startCatalogJob } from '../../../lib/catalog/spawnCatalogJob';
import { requireApiSession, canAccessAccount } from '../../../lib/rbac';
import { recordAuditLog } from '../../../lib/audit/recordAuditLog';
import { getMongoDb } from '../../../lib/mongo';

export const dynamic = 'force-dynamic';

async function checkKeyCredits(key) {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const res = await fetch(`https://api.scraperapi.com/account?api_key=${encodeURIComponent(key)}`, {
      signal: controller.signal,
      cache: 'no-store',
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const data = await res.json();
    const limit = Number(data?.requestLimit ?? 0);
    const used = Number(data?.requestCount ?? 0);
    return Math.max(0, limit - used);
  } catch {
    return null;
  }
}

async function ensureScraperCreditsAvailable() {
  try {
    const db = await getMongoDb();
    const [uiDocs, activeSetting] = await Promise.all([
      db.collection('scraper_api_keys').find({}).sort({ addedAt: -1 }).toArray(),
      db.collection('scraper_api_settings').findOne({ _id: 'active' }),
    ]);
    const rawEnv = [process.env.SCRAPER_API_KEYS, process.env.SCRAPER_API_KEY].filter(Boolean).join(',');
    const envKeys = [...new Set(rawEnv.split(/[\s,;]+/).map((k) => k.trim()).filter(Boolean))];
    const candidates = [
      ...uiDocs.map((d) => ({ id: String(d._id), key: String(d.key || '').trim() })),
      ...envKeys.map((k, idx) => ({ id: `env-${idx}`, key: k })),
    ].filter((c) => c.key);

    if (!candidates.length) {
      return { ok: false, error: 'No ScraperAPI keys configured. Add a key in Settings → ScraperAPI Keys.' };
    }

    const selectedId = String(activeSetting?.selectedKeyId || 'auto');
    const primary = selectedId !== 'auto' ? candidates.find((c) => c.id === selectedId) || candidates[0] : candidates[0];
    const primaryCredits = await checkKeyCredits(primary.key);
    if (primaryCredits === null || primaryCredits > 0) return { ok: true };

    for (const cand of candidates) {
      if (cand.key === primary.key) continue;
      const rem = await checkKeyCredits(cand.key);
      if (rem !== null && rem > 0) {
        await db.collection('scraper_api_settings').updateOne(
          { _id: 'active' },
          { $set: { selectedKeyId: cand.id, updatedAt: new Date().toISOString() } },
          { upsert: true }
        );
        return { ok: true };
      }
    }

    return {
      ok: false,
      error: 'All ScraperAPI keys have 0 credits left. Add a new key in Settings → ScraperAPI Keys before starting a run.',
    };
  } catch {
    return { ok: true };
  }
}

export async function GET() {
  const { session, response } = await requireApiSession('scraping');
  if (response) return response;

  const runs = await listCatalogRuns();
  const visible = Array.isArray(session.allowedAccountIds)
    ? runs.filter((run) => session.allowedAccountIds.includes(String(run.accountId || '')))
    : runs;
  return NextResponse.json({
    runs: visible.map((run) => ({
      runId: run.runId,
      keyword: run.keyword,
      status: run.status,
      accountName: run.accountName,
      notice: run.notice,
      startedAt: run.startedAt,
    })),
  });
}

export async function POST(request) {
  const { session, response } = await requireApiSession('scraping');
  if (response) return response;

  const body = await request.json().catch(() => ({}));
  if (!body.accountId) {
    return NextResponse.json({ error: 'Choose a seller account.' }, { status: 400 });
  }
  if (body.scrape !== false) {
    const creditCheck = await ensureScraperCreditsAvailable();
    if (!creditCheck.ok) {
      return NextResponse.json({ error: creditCheck.error }, { status: 400 });
    }
  }
  let account = null;
  let allAccounts = false;
  if (body.accountId === 'all') {
    if (Array.isArray(session.allowedAccountIds) && session.allowedAccountIds.length === 1) {
      account = await prisma.account.findUnique({ where: { id: session.allowedAccountIds[0] } });
      if (!account?.client_id || !account?.api_key) {
        return NextResponse.json({ error: 'Your assigned account has no Ozon credentials configured.' }, { status: 400 });
      }
    } else {
      const whereAccounts = Array.isArray(session.allowedAccountIds)
        ? { active: true, id: { in: session.allowedAccountIds } }
        : { active: true };
      const active = await prisma.account.findMany({ where: whereAccounts, orderBy: { name: 'asc' } });
      const valid = active.filter((a) => a.client_id && a.api_key);
      if (!valid.length) {
        return NextResponse.json({ error: 'No active accounts have Ozon credentials configured.' }, { status: 400 });
      }
      account = valid[0];
      allAccounts = !Array.isArray(session.allowedAccountIds);
    }
  } else {
    if (!canAccessAccount(session, body.accountId)) {
      return NextResponse.json({ error: 'You do not have access to this Ozon account.' }, { status: 403 });
    }
    account = await prisma.account.findUnique({ where: { id: String(body.accountId) } });
    if (!account?.client_id || !account?.api_key) {
      return NextResponse.json({ error: 'That account has no Ozon client id or API key.' }, { status: 400 });
    }
  }
  const runId = randomBytes(8).toString('hex');
  try {
    startCatalogJob({ runId, account, job: { ...body, accountId: allAccounts ? 'all' : account.id, allAccounts } });
    await recordAuditLog({
      session,
      request,
      category: 'SCRAPING',
      action: 'Started product scraping run',
      summary: `Started scraping run (${body.keyword || body.asins?.slice(0, 3).join(', ') || 'Catalog'}) for ${allAccounts ? 'All Accounts' : account.name}.`,
      accountName: allAccounts ? 'All Accounts' : account.name,
      metadata: { runId, keyword: body.keyword || '', asinCount: Array.isArray(body.asins) ? body.asins.length : 0 },
    });
  } catch (error) {
    return NextResponse.json({ error: error.message || 'The catalog run could not be started.' }, { status: error.status || 500 });
  }
  return NextResponse.json({ runId });
}
