import { prisma } from '../prisma';

const NOTIF_STATUSES = ['AWAITING_PACKAGING', 'AWAITING_DELIVERY'];

function summarizeProducts(rawJson) {
  if (!rawJson) return { name: 'Order item', sku: '', itemCount: 1 };
  try {
    const parsed = JSON.parse(rawJson);
    const products = Array.isArray(parsed?.products) ? parsed.products : [];
    const first = products[0] || {};
    const totalQty = products.reduce((sum, item) => sum + (Number(item?.quantity) || 1), 0);
    return {
      name: String(first.name || first.offer_id || 'Order item').trim(),
      sku: String(first.offer_id || first.sku || '').trim(),
      itemCount: products.length,
      totalQty: totalQty || 1,
    };
  } catch {
    return { name: 'Order item', sku: '', itemCount: 1, totalQty: 1 };
  }
}

function historyWhere(allowedAccountIds = null) {
  const where = { status: { in: NOTIF_STATUSES } };
  if (Array.isArray(allowedAccountIds)) {
    where.order = { account_id: { in: allowedAccountIds } };
  }
  return where;
}

export async function getLatestNotificationCursor(allowedAccountIds = null) {
  const latest = await prisma.orderStatusHistory.findFirst({
    where: historyWhere(allowedAccountIds),
    orderBy: { changed_at: 'desc' },
    select: { id: true, changed_at: true },
  });
  if (!latest) return '';
  return `${latest.id}:${latest.changed_at.toISOString()}`;
}

export async function listOrderNotifications(limit = 35, allowedAccountIds = null) {
  const rows = await prisma.orderStatusHistory.findMany({
    where: historyWhere(allowedAccountIds),
    orderBy: { changed_at: 'desc' },
    take: limit * 2,
    include: {
      order: {
        select: {
          id: true,
          posting_number: true,
          status: true,
          raw_json: true,
          account: { select: { id: true, name: true } },
        },
      },
    },
  });

  const seen = new Set();
  const notifications = [];

  for (const row of rows) {
    if (!row.order?.posting_number) continue;
    const dedupeKey = `${row.order_id}:${row.status}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const summary = summarizeProducts(row.order.raw_json);
    const isNew = row.status === 'AWAITING_PACKAGING';

    notifications.push({
      id: row.id,
      type: isNew ? 'NEW_ORDER' : 'AWAITING_SHIPPING',
      title: isNew ? 'New order received' : 'Moved to Awaiting Shipping',
      postingNumber: row.order.posting_number,
      orderId: row.order.id,
      accountName: row.order.account?.name || 'Account',
      productName: summary.name,
      sku: summary.sku,
      itemCount: summary.itemCount,
      totalQty: summary.totalQty,
      changedAt: row.changed_at.toISOString(),
    });

    if (notifications.length >= limit) break;
  }

  const latestCursor = rows[0] ? `${rows[0].id}:${rows[0].changed_at.toISOString()}` : '';
  return { notifications, latestCursor };
}
