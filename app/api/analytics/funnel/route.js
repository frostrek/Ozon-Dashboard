import { NextResponse } from 'next/server';
import { prisma } from '../../../../lib/prisma';
import { requireApiSession, resolveAccountScope } from '../../../../lib/rbac';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  const { session, response } = await requireApiSession('products');
  if (response) return response;

  try {
    const url = new URL(request.url);
    const accountId = url.searchParams.get('accountId') || 'all';
    const days = Math.min(30, Math.max(7, Number(url.searchParams.get('days')) || 14));
    const page = Math.max(1, Number(url.searchParams.get('page')) || 1);
    const limit = 50;
    const offset = (page - 1) * limit;
    const scope = resolveAccountScope(session, accountId);
    if (!scope.ok) return NextResponse.json({ error: scope.error }, { status: scope.status });

    const allAccounts = await prisma.account.findMany({
      where: { active: true },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });

    const where = { active: true };
    if (scope.filter && scope.filter !== 'all') where.id = String(scope.filter);
    const account = await prisma.account.findFirst({ where });
    if (!account || !account.client_id || !account.api_key) {
      return NextResponse.json({ error: 'No active Ozon account with API credentials found.' }, { status: 404 });
    }

    const dateTo = new Date();
    const dateFrom = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const fmt = (d) => d.toISOString().slice(0, 10);

    const res = await fetch('https://api-seller.ozon.ru/v1/analytics/data', {
      method: 'POST',
      headers: {
        'Client-Id': account.client_id,
        'Api-Key': account.api_key,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        date_from: fmt(dateFrom),
        date_to: fmt(dateTo),
        metrics: ['hits_view', 'hits_tocart', 'ordered_units', 'revenue'],
        dimension: ['sku'],
        sort: [{ key: 'hits_view', order: 'DESC' }],
        limit,
        offset,
      }),
      cache: 'no-store',
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return NextResponse.json(
        { error: data?.message || `Ozon /v1/analytics/data failed (HTTP ${res.status})` },
        { status: 502 }
      );
    }

    const raw = Array.isArray(data?.result?.data) ? data.result.data : [];
    const rows = raw.map((item) => {
      const dim = item.dimensions?.[0] || {};
      const [views = 0, toCart = 0, orders = 0, revenue = 0] = item.metrics || [];
      const cartRate = views > 0 ? Number(((toCart / views) * 100).toFixed(1)) : 0;
      const orderRate = views > 0 ? Number(((orders / views) * 100).toFixed(1)) : 0;
      const abandonRate = toCart > 0 ? Number((Math.max(0, (toCart - orders) / toCart) * 100).toFixed(1)) : 0;
      return {
        sku: dim.id || '',
        name: dim.name || dim.id || 'Unknown',
        views,
        toCart,
        orders,
        revenue,
        cartRate,
        orderRate,
        abandonRate,
      };
    });

    return NextResponse.json({
      account: { id: account.id, name: account.name },
      accounts: allAccounts,
      rows,
      days,
      page,
      hasMore: rows.length === limit,
    });
  } catch (err) {
    return NextResponse.json({ error: err.message || 'Could not load Ozon analytics.' }, { status: 500 });
  }
}
