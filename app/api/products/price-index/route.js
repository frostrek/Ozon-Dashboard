import { NextResponse } from 'next/server';
import { prisma } from '../../../../lib/prisma';
import { requireApiSession, resolveAccountScope } from '../../../../lib/rbac';

export const dynamic = 'force-dynamic';

async function getOzonAccount(session, requestedAccountId) {
  const scope = resolveAccountScope(session, requestedAccountId || 'all');
  if (!scope.ok) return { error: scope.error, status: scope.status };

  const where = { active: true };
  if (scope.filter && scope.filter !== 'all') {
    where.id = String(scope.filter);
  }
  const account = await prisma.account.findFirst({ where });
  if (!account || !account.client_id || !account.api_key) {
    return { error: 'No active Ozon account with API credentials found.', status: 404 };
  }
  return { account };
}

export async function GET(request) {
  const { session, response } = await requireApiSession('products');
  if (response) return response;

  try {
    const url = new URL(request.url);
    const accountId = url.searchParams.get('accountId') || 'all';
    const indexFilter = url.searchParams.get('indexFilter') || 'all';

    const { account, error, status } = await getOzonAccount(session, accountId);
    if (error) return NextResponse.json({ error }, { status });

    const res = await fetch('https://api-seller.ozon.ru/v5/product/info/prices', {
      method: 'POST',
      headers: {
        'Client-Id': account.client_id,
        'Api-Key': account.api_key,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        filter: { visibility: 'ALL' },
        limit: 100,
      }),
      cache: 'no-store',
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return NextResponse.json(
        { error: data?.message || `Ozon /v5/product/info/prices failed (HTTP ${res.status})` },
        { status: 502 }
      );
    }

    const items = Array.isArray(data?.items) ? data.items : Array.isArray(data?.result?.items) ? data.result.items : [];
    const ozonIds = items.map((i) => String(i.product_id)).filter(Boolean);
    const localProducts = ozonIds.length
      ? await prisma.product.findMany({
          where: { account_id: account.id, ozon_id: { in: ozonIds } },
          select: { ozon_id: true, sku: true, name: true, stock: true },
        })
      : [];
    const localMap = new Map(localProducts.map((p) => [String(p.ozon_id), p]));

    const allRows = items.map((item) => {
      const local = localMap.get(String(item.product_id)) || {};
      const priceObj = item.price || {};
      const indexes = item.price_indexes || {};
      const colorIndex = String(indexes.color_index || 'WITHOUT_INDEX').toUpperCase();
      const currentPrice = Number(priceObj.price || 0);
      const minPrice = Number(priceObj.min_price || 0);
      const marketingPrice = Number(priceObj.marketing_price || 0);

      const extRef =
        Number(indexes.ozon_index_data?.minimal_price || 0) ||
        Number(indexes.external_index_data?.minimal_price || 0) ||
        Number(indexes.self_marketplaces_index_data?.minimal_price || 0) ||
        0;

      let suggestedPrice = currentPrice;
      if (colorIndex === 'RED' && extRef > 0) {
        suggestedPrice = Math.max(minPrice || 0, Number((extRef * 0.99).toFixed(2)));
      } else if (colorIndex === 'YELLOW' && extRef > 0) {
        suggestedPrice = Math.max(minPrice || 0, Number(extRef.toFixed(2)));
      }

      return {
        productId: item.product_id,
        offerId: item.offer_id || local.sku || String(item.product_id),
        name: local.name || item.offer_id || `Product #${item.product_id}`,
        stock: Number(local.stock ?? 0),
        currentPrice,
        minPrice,
        marketingPrice,
        colorIndex,
        competitorPrice: extRef,
        suggestedPrice,
      };
    });

    const summary = {
      total: allRows.length,
      green: allRows.filter((r) => r.colorIndex === 'GREEN').length,
      yellow: allRows.filter((r) => r.colorIndex === 'YELLOW').length,
      red: allRows.filter((r) => r.colorIndex === 'RED').length,
      none: allRows.filter((r) => r.colorIndex === 'WITHOUT_INDEX').length,
    };

    const filtered =
      indexFilter === 'all' ? allRows : allRows.filter((r) => r.colorIndex === indexFilter);

    return NextResponse.json({
      account: { id: account.id, name: account.name },
      rows: filtered,
      summary,
    });
  } catch (err) {
    return NextResponse.json({ error: err.message || 'Could not load Ozon price index.' }, { status: 500 });
  }
}

export async function POST(request) {
  const { session, response } = await requireApiSession('products');
  if (response) return response;

  try {
    const body = await request.json().catch(() => ({}));
    const accountId = body.accountId || 'all';
    const updates = Array.isArray(body.updates) ? body.updates : [];

    if (updates.length === 0) {
      return NextResponse.json({ error: 'At least one price update is required.' }, { status: 400 });
    }

    const { account, error, status } = await getOzonAccount(session, accountId);
    if (error) return NextResponse.json({ error }, { status });

    const pricesPayload = updates.map((u) => ({
      product_id: Number(u.productId),
      offer_id: String(u.offerId),
      price: String(Number(u.newPrice).toFixed(2)),
      ...(Number(u.minPrice) > 0 ? { min_price: String(Number(u.minPrice).toFixed(2)) } : {}),
    }));

    const ozonRes = await fetch('https://api-seller.ozon.ru/v1/product/import/prices', {
      method: 'POST',
      headers: {
        'Client-Id': account.client_id,
        'Api-Key': account.api_key,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ prices: pricesPayload }),
    });
    const ozonData = await ozonRes.json().catch(() => ({}));
    if (!ozonRes.ok) {
      return NextResponse.json(
        { error: ozonData?.message || `Ozon price update failed (HTTP ${ozonRes.status})` },
        { status: 502 }
      );
    }

    await Promise.all(
      updates.map((u) =>
        prisma.product.updateMany({
          where: { account_id: account.id, ozon_id: String(u.productId) },
          data: { price: Number(u.newPrice) },
        })
      )
    );

    return NextResponse.json({ ok: true, updated: updates.length });
  } catch (err) {
    return NextResponse.json({ error: err.message || 'Could not update prices.' }, { status: 500 });
  }
}
