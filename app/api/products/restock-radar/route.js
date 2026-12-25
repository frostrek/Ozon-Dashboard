import { NextResponse } from 'next/server';
import { prisma } from '../../../../lib/prisma';
import { requireApiSession, resolveAccountScope } from '../../../../lib/rbac';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  const { session, response } = await requireApiSession('products');
  if (response) return response;

  try {
    const url = new URL(request.url);
    const days = Math.min(90, Math.max(7, Number(url.searchParams.get('days')) || 30));
    const urgencyFilter = url.searchParams.get('urgency') || 'all';
    const scope = resolveAccountScope(session, url.searchParams.get('account') || 'all');
    if (!scope.ok) return NextResponse.json({ error: scope.error }, { status: scope.status });
    const account = scope.filter || 'all';

    const sinceDate = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const where = {
      status: { not: 'cancelled' },
      created_at: { gte: sinceDate },
    };
    if (account !== 'all') {
      where.account_id = String(account);
    }

    const [orders, accountRows] = await Promise.all([
      prisma.order.findMany({
        where,
        select: {
          account_id: true,
          raw_json: true,
        },
        take: 15000,
      }),
      prisma.account.findMany({ select: { id: true, name: true } }),
    ]);
    const accountNames = Object.fromEntries(accountRows.map((a) => [a.id, a.name]));

    const agg = new Map();
    for (const ord of orders) {
      let parsed = {};
      try {
        parsed = typeof ord.raw_json === 'string' ? JSON.parse(ord.raw_json) : (ord.raw_json || {});
      } catch {
        continue;
      }
      const items = Array.isArray(parsed.products) ? parsed.products : [];
      for (const item of items) {
        const offerId = String(item.offer_id || '').trim();
        if (!offerId) continue;
        const key = `${ord.account_id}::${offerId}`;
        const qty = Number(item.quantity || 1);
        const price = Number(item.price || 0);
        const cur = agg.get(key) || {
          accountId: ord.account_id,
          offerId,
          sku: String(item.sku || ''),
          name: String(item.name || offerId),
          unitsSold: 0,
          orderCount: 0,
          revenue: 0,
        };
        cur.unitsSold += qty;
        cur.orderCount += 1;
        cur.revenue += price * qty;
        agg.set(key, cur);
      }
    }

    const topOrdered = [...agg.values()]
      .sort((a, b) => b.unitsSold - a.unitsSold)
      .slice(0, 150);

    const offerIds = [...new Set(topOrdered.map((r) => r.offerId))];
    const productDocs = offerIds.length
      ? await prisma.product.findMany({
          where: { sku: { in: offerIds } },
          select: {
            account_id: true,
            sku: true,
            name: true,
            price: true,
            stock: true,
            reserved_stock: true,
          },
        })
      : [];

    const productMap = new Map();
    for (const p of productDocs) {
      productMap.set(`${p.account_id}::${p.sku}`, p);
      if (!productMap.has(`::${p.sku}`)) {
        productMap.set(`::${p.sku}`, p);
      }
    }

    const rows = topOrdered.map((item) => {
      const prod = productMap.get(`${item.accountId}::${item.offerId}`) || productMap.get(`::${item.offerId}`) || {};
      const stock = Number(prod.stock ?? 0);
      const reserved = Number(prod.reserved_stock ?? 0);
      const dailyVelocity = Number((item.unitsSold / days).toFixed(2));
      const daysLeft = stock <= 0 ? 0 : dailyVelocity > 0 ? Math.round(stock / dailyVelocity) : 999;

      let urgency = 'healthy';
      if (stock <= 0) urgency = 'out_of_stock';
      else if (daysLeft <= 7) urgency = 'critical';
      else if (daysLeft <= 14) urgency = 'low';

      const unitPrice = Number(prod.price ?? 0);
      const revenue = item.revenue > 0 ? item.revenue : unitPrice * item.unitsSold;
      const resolvedAccountName =
        (typeof accountNames?.get === 'function' ? accountNames.get(item.accountId) : accountNames?.[item.accountId]) ||
        `Account #${item.accountId}`;

      return {
        offerId: item.offerId,
        sku: item.sku,
        accountId: String(item.accountId),
        accountName: resolvedAccountName,
        title: prod.name || item.name || item.offerId,
        price: unitPrice,
        stock,
        reserved,
        unitsSold: item.unitsSold,
        orderCount: item.orderCount,
        revenue: Number(revenue.toFixed(2)),
        dailyVelocity,
        daysLeft,
        urgency,
      };
    });

    const summary = {
      totalWinners: rows.length,
      outOfStock: rows.filter((r) => r.urgency === 'out_of_stock').length,
      critical: rows.filter((r) => r.urgency === 'critical').length,
      low: rows.filter((r) => r.urgency === 'low').length,
      totalRevenue: Number(rows.reduce((s, r) => s + r.revenue, 0).toFixed(2)),
    };

    const filtered = urgencyFilter === 'all' ? rows : rows.filter((r) => r.urgency === urgencyFilter);
    return NextResponse.json({ rows: filtered.slice(0, 100), summary, days });
  } catch (error) {
    return NextResponse.json({ error: error.message || 'Could not load restock radar.' }, { status: 500 });
  }
}
