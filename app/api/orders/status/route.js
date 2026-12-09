import { NextResponse } from 'next/server';
import { prisma } from '../../../../lib/prisma';
import { nextOzonStatuses } from '../../../../lib/orders/statusMap';
import { changePostingStatus, listCancelReasons } from '../../../../lib/ozon/changeOrderStatus';
import { bumpOrdersCache } from '../../../../lib/orders/listOrders';
import { requireApiSession, canAccessAccount } from '../../../../lib/rbac';
import { recordAuditLog, formatPostingSample } from '../../../../lib/audit/recordAuditLog';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const TARGETS = new Set(['awaiting_deliver', 'delivering', 'delivered', 'cancelled']);

async function loadOrders(ids) {
  return prisma.order.findMany({
    where: { id: { in: ids } },
    include: { account: true },
  });
}

export async function POST(request) {
  const { session, response } = await requireApiSession('orders');
  if (response) return response;

  const body = await request.json().catch(() => ({}));
  const ids = [...new Set((Array.isArray(body.ids) ? body.ids : []).map((id) => String(id || '').trim()).filter(Boolean))].slice(0, 50);
  if (!ids.length) return NextResponse.json({ error: 'Select at least one order.' }, { status: 400 });

  const allRows = await loadOrders(ids);
  const rows = allRows.filter((order) => canAccessAccount(session, order.account_id));
  if (!rows.length) return NextResponse.json({ error: allRows.length ? 'You do not have access to those orders.' : 'Those orders are no longer on this page.' }, { status: allRows.length ? 403 : 404 });

  if (body.action === 'reasons') {
    const order = rows[0];
    try {
      const reasons = await listCancelReasons(order.account, order.posting_number);
      return NextResponse.json({ reasons });
    } catch (error) {
      return NextResponse.json({ error: error.message || 'Cancellation reasons could not be loaded.' }, { status: 500 });
    }
  }

  const target = String(body.status || '');
  if (!TARGETS.has(target)) return NextResponse.json({ error: 'Choose a status Ozon can accept.' }, { status: 400 });

  const updated = [];
  const failed = [];
  const CONCURRENCY = 3;
  const queue = [...rows];

  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, queue.length) || 1 }, async () => {
      while (queue.length) {
        const order = queue.shift();
        if (!order) break;
        let parsed = {};
        try { parsed = JSON.parse(order.raw_json || '{}'); } catch { parsed = {}; }
        const current = parsed.status || '';
        const allowed = nextOzonStatuses(current, parsed.tpl_integration_type);
        if (!allowed.includes(target)) {
          failed.push({ id: order.id, postingNumber: order.posting_number, error: 'Ozon does not allow that status change for this order.' });
          continue;
        }
        try {
          const result = await changePostingStatus(order.account, { ...parsed, posting_number: order.posting_number }, target, {
            reasonId: body.cancelReasonId,
            message: body.cancelReasonMessage,
          });
          parsed.status = result.ozonStatus;
          await Promise.all([
            prisma.order.update({
              where: { id: order.id },
              data: { status: result.status, raw_json: JSON.stringify(parsed) },
            }),
            prisma.orderStatusHistory.create({
              data: { order_id: order.id, status: result.status },
            }),
          ]);
          updated.push({ id: order.id, status: result.status, ozonStatus: result.ozonStatus, postingNumber: order.posting_number });
        } catch (error) {
          failed.push({ id: order.id, postingNumber: order.posting_number, error: error.message || 'Ozon did not change this order.' });
        }
      }
    })
  );

  if (updated.length > 0) {
    bumpOrdersCache();
    const label = target === 'awaiting_deliver' ? 'Moved orders to Awaiting Shipping' : `Updated orders to ${target}`;
    const postings = updated.map((u) => u.postingNumber);
    await recordAuditLog({
      session,
      request,
      category: 'ORDERS',
      action: label,
      summary: `${label} for ${updated.length} order${updated.length === 1 ? '' : 's'}: ${formatPostingSample(postings)}.`,
      metadata: { target, updatedCount: updated.length, failedCount: failed.length, postings: postings.slice(0, 20) },
    });
  }
  return NextResponse.json({ updated, failed });
}
