import { NextResponse } from 'next/server';
import { prisma } from '../../../../lib/prisma';
import { startPipelineRun } from '../../../../lib/pipeline/spawnRun';
import { recoverStaleRuns } from '../../../../lib/pipeline/recoverRuns';

export const dynamic = 'force-dynamic';

export async function POST(req) {
  await recoverStaleRuns();

  try {
    let accountId;
    let runAll = false;
    let dateFrom = '';
    let dateTo = '';
    let sinceIso = '';
    let toIso = '';
    let orderStatus = '';

    const contentType = req.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const body = await req.json();
      accountId = body.accountId;
      runAll = Boolean(body.all);
      dateFrom = body.dateFrom;
      dateTo = body.dateTo;
      sinceIso = body.sinceIso || '';
      toIso = body.toIso || '';
      orderStatus = body.orderStatus || '';
    } else {
      const formData = await req.formData();
      accountId = formData.get('accountId');
      runAll = Boolean(formData.get('all'));
    }

    if (runAll) {
      const accounts = await prisma.account.findMany({ where: { active: true } });
      const runIds = [];
      const skipped = [];
      for (const account of accounts) {
        if (!account.client_id || !account.api_key) continue;
        try {
          const started = await startPipelineRun(account.id);
          runIds.push(started.runId);
        } catch (err) {
          if (err.status === 409) {
            skipped.push({ accountId: account.id, error: err.message });
            continue;
          }
          throw err;
        }
      }
      return NextResponse.json({ runIds, skipped });
    }

    if (!accountId) {
      return NextResponse.json({ error: 'Missing account info' }, { status: 400 });
    }

    const dates = {};
    if (sinceIso && toIso) {
      const s = new Date(sinceIso);
      const t = new Date(toIso);
      if (Number.isNaN(s.getTime()) || Number.isNaN(t.getTime()) || s > t) {
        return NextResponse.json({ error: 'The start date/time must be on or before the end date/time.' }, { status: 400 });
      }
      dates.sinceIso = s.toISOString();
      dates.toIso = t.toISOString();
    } else if (dateFrom || dateTo) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateFrom)) || !/^\d{4}-\d{2}-\d{2}$/.test(String(dateTo)) || dateFrom > dateTo) {
        return NextResponse.json({ error: 'Choose a from date and an end date. The from date must be on or before the end date.' }, { status: 400 });
      }
      dates.dateFrom = String(dateFrom);
      dates.dateTo = String(dateTo);
    }
    if (orderStatus === 'awaiting_packaging' || orderStatus === 'awaiting_deliver') {
      dates.orderStatus = orderStatus;
    }

    const started = await startPipelineRun(String(accountId), dates);
    return NextResponse.json({ runId: started.runId, pid: started.pid });
  } catch (error) {
    const status = error.status || 500;
    console.error('[API /pipeline/start] ERROR:', error.message);
    return NextResponse.json({ error: error.message }, { status });
  }
}
