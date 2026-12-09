import { randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import { prisma } from '../../../lib/prisma';
import { listCatalogRuns } from '../../../lib/catalog/listRuns';
import { startCatalogJob } from '../../../lib/catalog/spawnCatalogJob';
import { requireApiSession, canAccessAccount } from '../../../lib/rbac';
import { recordAuditLog } from '../../../lib/audit/recordAuditLog';

export const dynamic = 'force-dynamic';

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
