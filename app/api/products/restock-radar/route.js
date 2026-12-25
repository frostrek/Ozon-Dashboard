import { NextResponse } from 'next/server';
import { getMongoDb } from '../../../../lib/mongo';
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

    const db = await getMongoDb();
    const sinceDate = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const sinceIso = sinceDate.toISOString();

    const matchStage = {
      status: { $ne: 'cancelled' },
      $or: [
        { in_process_at: { $gte: sinceDate } },
        { in_process_at: { $gte: sinceIso } },
        { created_at: { $gte: sinceDate } },
        { created_at: { $gte: sinceIso } },
      ],
    };
    if (account !== 'all') {
      matchStage.$and = [{ $or: [{ accountId: account }, { accountName: account }] }];
    }

    const topOrdered = await db
      .collection('orders')
      .aggregate([
        { $match: matchStage },
        { $unwind: '$products' },
        {
          $group: {
            _id: {
              offerId: '$products.offer_id',
              accountId: '$accountId',
            },
            accountName: { $first: '$accountName' },
            sku: { $first: '$products.sku' },
            name: { $first: '$products.name' },
            unitsSold: { $sum: { $ifNull: ['$products.quantity', 1] } },
            orderCount: { $sum: 1 },
            revenue: {
              $sum: {
                $multiply: [
                  { $toDouble: { $ifNull: ['$products.price', 0] } },
                  { $ifNull: ['$products.quantity', 1] },
                ],
              },
            },
          },
        },
        { $sort: { unitsSold: -1 } },
        { $limit: 150 },
      ])
      .toArray();

    const offerIds = [...new Set(topOrdered.map((r) => r._id?.offerId).filter(Boolean))];
    const productDocs = offerIds.length
      ? await db
          .collection('products')
          .find(
            { offer_id: { $in: offerIds } },
            {
              projection: {
                offer_id: 1,
                accountId: 1,
                accountName: 1,
                title: 1,
                name: 1,
                price: 1,
                stock: 1,
                present: 1,
                reserved: 1,
                image: 1,
                primary_image: 1,
                status: 1,
              },
            }
          )
          .toArray()
      : [];

    const productMap = new Map();
    for (const p of productDocs) {
      const key = `${p.accountId || ''}::${p.offer_id || ''}`;
      productMap.set(key, p);
      if (!productMap.has(`::${p.offer_id || ''}`)) {
        productMap.set(`::${p.offer_id || ''}`, p);
      }
    }

    const rows = topOrdered.map((item) => {
      const offerId = String(item._id?.offerId || '');
      const accountId = String(item._id?.accountId || '');
      const prod = productMap.get(`${accountId}::${offerId}`) || productMap.get(`::${offerId}`) || {};
      const stock = Number(prod.present ?? prod.stock ?? 0);
      const reserved = Number(prod.reserved ?? 0);
      const dailyVelocity = Number((item.unitsSold / days).toFixed(2));
      const daysLeft = stock <= 0 ? 0 : dailyVelocity > 0 ? Math.round(stock / dailyVelocity) : 999;

      let urgency = 'healthy';
      if (stock <= 0) urgency = 'out_of_stock';
      else if (daysLeft <= 7) urgency = 'critical';
      else if (daysLeft <= 14) urgency = 'low';

      return {
        offerId,
        sku: item.sku || '',
        accountId,
        accountName: prod.accountName || item.accountName || accountId || '—',
        title: prod.title || prod.name || item.name || offerId,
        image: prod.primary_image || prod.image || '',
        price: Number(prod.price ?? 0),
        stock,
        reserved,
        unitsSold: item.unitsSold,
        orderCount: item.orderCount,
        revenue: Number(item.revenue.toFixed(2)),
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

    const filtered =
      urgencyFilter === 'all' ? rows : rows.filter((r) => r.urgency === urgencyFilter);

    return NextResponse.json({ rows: filtered.slice(0, 100), summary, days });
  } catch (error) {
    return NextResponse.json({ error: error.message || 'Could not load restock radar.' }, { status: 500 });
  }
}
