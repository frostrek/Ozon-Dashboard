import { NextResponse } from 'next/server';
import { prisma } from '../../../../lib/prisma';
import { syncOrdersFromOzon } from '../../../../lib/orders/syncOrders';
import { requireApiSession, canAccessAccount } from '../../../../lib/rbac';
import { recordAuditLog } from '../../../../lib/audit/recordAuditLog';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

export async function GET() {
  const { session, response } = await requireApiSession('orders');
  if (response) return response;

  try {
    const latest = await prisma.order.findFirst({
      where: Array.isArray(session.allowedAccountIds) ? { account_id: { in: session.allowedAccountIds } } : {},
      orderBy: { updated_at: 'desc' },
      select: { updated_at: true },
    });
    return NextResponse.json({
      lastOrderUpdate: latest?.updated_at || null,
    });
  } catch (error) {
    return NextResponse.json({ error: error.message || 'Could not check order sync status.' }, { status: 500 });
  }
}

export async function POST(request) {
  const { session, response } = await requireApiSession('orders');
  if (response) return response;

  const body = await request.json().catch(() => ({}));
  const requested = String(body.accountId || 'all').trim();
  if (requested && requested !== 'all' && !canAccessAccount(session, requested)) {
    return NextResponse.json({ error: 'You do not have access to this Ozon account.' }, { status: 403 });
  }

  try {
    let targetAccountId = requested || 'all';
    if (targetAccountId === 'all' && Array.isArray(session.allowedAccountIds)) {
      if (session.allowedAccountIds.length === 1) {
        targetAccountId = session.allowedAccountIds[0];
      } else {
        const results = await Promise.all(
          session.allowedAccountIds.map((accId) =>
            syncOrdersFromOzon({
              accountId: accId,
              mode: body.mode === 'historical' ? 'historical' : 'current',
              from: body.from || '',
              to: body.to || '',
              fromTime: body.fromTime || '',
              toTime: body.toTime || '',
            }),
          ),
        );
        return NextResponse.json({ results });
      }
    }

    const result = await syncOrdersFromOzon({
      accountId: targetAccountId,
      mode: body.mode === 'historical' ? 'historical' : 'current',
      from: body.from || '',
      to: body.to || '',
      fromTime: body.fromTime || '',
      toTime: body.toTime || '',
    });
    await recordAuditLog({
      session,
      request,
      category: 'ORDERS',
      action: body.mode === 'historical' ? 'Fetched historical orders from Ozon' : 'Synced orders from Ozon',
      summary: `${body.mode === 'historical' ? 'Historical order fetch' : 'Order sync'} (${targetAccountId === 'all' ? 'All allowed accounts' : targetAccountId}).`,
      metadata: { mode: body.mode || 'current', accountId: targetAccountId },
    });
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json({ error: error.message || 'Order sync failed.' }, { status: 500 });
  }
}
