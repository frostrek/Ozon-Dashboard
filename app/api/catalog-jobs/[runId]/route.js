import { randomBytes } from 'node:crypto';
import { copyFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { NextResponse } from 'next/server';
import { prisma } from '../../../../lib/prisma';
import { assignRunAccount, deleteCatalogRun, isSafeRunId, readCatalogJob, readCatalogStatus, stopCatalogRun } from '../../../../lib/catalog/listRuns';
import { loadCatalogRun } from '../../../../lib/catalog/runStore';
import { startCatalogJob } from '../../../../lib/catalog/spawnCatalogJob';

export const dynamic = 'force-dynamic';

export async function GET(_request, { params }) {
  if (!isSafeRunId(params.runId)) {
    return NextResponse.json({ error: 'That run id is not valid.' }, { status: 400 });
  }
  const status = await readCatalogStatus(params.runId);
  if (!status) return NextResponse.json({ error: 'This run is not on the server.' }, { status: 404 });
  return NextResponse.json(status);
}

export async function POST(request, { params }) {
  if (!isSafeRunId(params.runId)) {
    return NextResponse.json({ error: 'That run id is not valid.' }, { status: 400 });
  }
  const body = await request.json().catch(() => ({}));
  if (body.action === 'stop') {
    if (!await stopCatalogRun(params.runId)) {
      return NextResponse.json({ error: 'This run is not on the server.' }, { status: 404 });
    }
    const status = await readCatalogStatus(params.runId);
    if (!status) return NextResponse.json({ error: 'This run is not on the server.' }, { status: 404 });
    return NextResponse.json(status);
  }
  if (body.action === 'account') {
    if (body.accountId === 'all') {
      if (!await assignRunAccount(params.runId, 'all')) {
        return NextResponse.json({ error: 'This run is not on the server.' }, { status: 404 });
      }
      const status = await readCatalogStatus(params.runId);
      if (!status) return NextResponse.json({ error: 'This run is not on the server.' }, { status: 404 });
      return NextResponse.json({ ...status, accountId: 'all', accountName: 'All Accounts' });
    }
    const nextAccount = await prisma.account.findUnique({ where: { id: String(body.accountId || '') } });
    if (!nextAccount?.client_id || !nextAccount?.api_key) {
      return NextResponse.json({ error: 'That account has no Ozon client id or API key.' }, { status: 400 });
    }
    if (!await assignRunAccount(params.runId, nextAccount.id)) {
      return NextResponse.json({ error: 'This run is not on the server.' }, { status: 404 });
    }
    const status = await readCatalogStatus(params.runId);
    if (!status) return NextResponse.json({ error: 'This run is not on the server.' }, { status: 404 });
    return NextResponse.json({ ...status, accountName: nextAccount.name });
  }
  let job = readCatalogJob(params.runId);
  if (!job) {
    const stored = await loadCatalogRun(params.runId).catch(() => null);
    job = stored?.job || null;
  }
  if (!job) return NextResponse.json({ error: 'This run is not on the server.' }, { status: 404 });

  const action = body.action || job.action || 'push';
  const isAllAccounts = job.accountId === 'all' || Boolean(job.allAccounts);
  let targetAccounts = [];
  if (isAllAccounts) {
    const active = await prisma.account.findMany({ where: { active: true }, orderBy: { name: 'asc' } });
    targetAccounts = active.filter((a) => a.client_id && a.api_key);
  } else {
    const single = await prisma.account.findUnique({ where: { id: String(job.accountId || '') } });
    if (single?.client_id && single?.api_key) targetAccounts = [single];
  }
  if (!targetAccounts.length) {
    return NextResponse.json({ error: 'That account has no Ozon client id or API key.' }, { status: 400 });
  }

  const nextAsins = body.asins || (body.asin ? [body.asin] : job.asins) || [];
  const extraRunIds = [];
  try {
    startCatalogJob({
      runId: params.runId,
      account: targetAccounts[0],
      preserveStatus: true,
      job: {
        ...job,
        accountId: isAllAccounts ? 'all' : targetAccounts[0].id,
        action,
        asin: body.asin || job.asin || '',
        asins: nextAsins,
      },
    });

    if ((action === 'push' || action === 'retry') && targetAccounts.length > 1) {
      const runsDir = path.join(process.cwd(), 'runs', 'catalog-runs');
      const srcProducts = path.join(runsDir, `${params.runId}.products.json`);
      for (const extraAccount of targetAccounts.slice(1)) {
        const extraRunId = randomBytes(8).toString('hex');
        if (existsSync(srcProducts)) {
          copyFileSync(srcProducts, path.join(runsDir, `${extraRunId}.products.json`));
        }
        startCatalogJob({
          runId: extraRunId,
          account: extraAccount,
          job: {
            ...job,
            accountId: extraAccount.id,
            allAccounts: false,
            action: 'push',
            scrape: false,
            resume: false,
            asin: body.asin || job.asin || '',
            asins: nextAsins,
          },
        });
        extraRunIds.push(extraRunId);
      }
    }
  } catch (error) {
    return NextResponse.json({ error: error.message || 'The run could not be continued.' }, { status: error.status || 500 });
  }
  return NextResponse.json({ ok: true, runId: params.runId, extraRunIds });
}

export async function DELETE(_request, { params }) {
  const { runId } = params;
  if (!isSafeRunId(runId)) {
    return NextResponse.json({ error: 'That run id is not valid.' }, { status: 400 });
  }
  const status = await readCatalogStatus(runId);
  if (status && (status.status === 'pending' || status.status === 'running')) {
    return NextResponse.json({ error: 'Wait until this run finishes before deleting it.' }, { status: 409 });
  }
  await deleteCatalogRun(runId);
  return NextResponse.json({ ok: true, runId });
}
