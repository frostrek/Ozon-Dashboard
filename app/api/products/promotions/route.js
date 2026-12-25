import { NextResponse } from 'next/server';
import { prisma } from '../../../../lib/prisma';
import { requireApiSession, resolveAccountScope } from '../../../../lib/rbac';
import { translateBulk } from '../../../../lib/labels/utils/translate';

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
    const actionId = url.searchParams.get('actionId') || '';

    const { account, error, status } = await getOzonAccount(session, accountId);
    if (error) return NextResponse.json({ error }, { status });

    const headers = {
      'Client-Id': account.client_id,
      'Api-Key': account.api_key,
      'Content-Type': 'application/json',
    };

    if (!actionId) {
      const res = await fetch('https://api-seller.ozon.ru/v1/actions', {
        method: 'GET',
        headers,
        cache: 'no-store',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return NextResponse.json(
          { error: data?.message || `Ozon /v1/actions failed (HTTP ${res.status})` },
          { status: 502 }
        );
      }
      const actions = Array.isArray(data?.result) ? data.result : [];
      const titles = actions.map((a) => String(a.title || ''));
      let translatedTitles = titles;
      try {
        translatedTitles = await translateBulk(titles);
      } catch {
        // fallback to original Russian titles
      }
      return NextResponse.json({
        account: { id: account.id, name: account.name },
        actions: actions.map((a, idx) => ({
          id: a.id,
          title: translatedTitles[idx] || a.title,
          originalTitle: a.title,
          dateStart: a.date_start,
          dateEnd: a.date_end,
          potentialCount: a.potential_products_count ?? 0,
          participatingCount: a.participating_products_count ?? 0,
          discountType: a.discount_type || '',
          discountValue: a.discount_value ?? 0,
          isParticipating: Boolean(a.is_participating),
        })),
      });
    }

    const candRes = await fetch('https://api-seller.ozon.ru/v1/actions/candidates', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        action_id: Number(actionId),
        limit: 100,
        offset: 0,
      }),
      cache: 'no-store',
    });
    const candData = await candRes.json().catch(() => ({}));
    if (!candRes.ok) {
      return NextResponse.json(
        { error: candData?.message || `Ozon /v1/actions/candidates failed (HTTP ${candRes.status})` },
        { status: 502 }
      );
    }

    const rawProducts = Array.isArray(candData?.result?.products) ? candData.result.products : [];
    const ozonIds = rawProducts.map((p) => String(p.id)).filter(Boolean);
    const localProducts = ozonIds.length
      ? await prisma.product.findMany({
          where: { account_id: account.id, ozon_id: { in: ozonIds } },
          select: { ozon_id: true, sku: true, name: true, price: true, stock: true },
        })
      : [];
    const localMap = new Map(localProducts.map((p) => [String(p.ozon_id), p]));

    const products = rawProducts.map((p) => {
      const local = localMap.get(String(p.id)) || {};
      const currentPrice = Number(p.price ?? local.price ?? 0);
      const maxActionPrice = Number(p.max_action_price ?? p.action_price ?? 0);
      const discountPct =
        currentPrice > 0 && maxActionPrice > 0
          ? Number((((currentPrice - maxActionPrice) / currentPrice) * 100).toFixed(1))
          : 0;
      return {
        productId: p.id,
        sku: local.sku || String(p.id),
        name: local.name || `Ozon Product #${p.id}`,
        currentPrice,
        maxActionPrice,
        discountPct,
        stock: Number(p.stock ?? local.stock ?? 0),
      };
    });

    return NextResponse.json({
      account: { id: account.id, name: account.name },
      actionId: Number(actionId),
      products,
    });
  } catch (err) {
    return NextResponse.json({ error: err.message || 'Could not load Ozon promotions.' }, { status: 500 });
  }
}

export async function POST(request) {
  const { session, response } = await requireApiSession('products');
  if (response) return response;

  try {
    const body = await request.json().catch(() => ({}));
    const accountId = body.accountId || 'all';
    const actionId = Number(body.actionId);
    const products = Array.isArray(body.products) ? body.products : [];

    if (!actionId || products.length === 0) {
      return NextResponse.json({ error: 'actionId and at least one product are required.' }, { status: 400 });
    }

    const { account, error, status } = await getOzonAccount(session, accountId);
    if (error) return NextResponse.json({ error }, { status });

    const res = await fetch('https://api-seller.ozon.ru/v1/actions/products/activate', {
      method: 'POST',
      headers: {
        'Client-Id': account.client_id,
        'Api-Key': account.api_key,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        action_id: actionId,
        products: products.map((p) => ({
          product_id: Number(p.productId),
          action_price: Number(p.actionPrice),
          stock: Number(p.stock || 0),
        })),
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return NextResponse.json(
        { error: data?.message || `Ozon activate failed (HTTP ${res.status})` },
        { status: 502 }
      );
    }

    return NextResponse.json({
      ok: true,
      productIds: data?.result?.product_ids || [],
      rejected: data?.result?.rejected || [],
    });
  } catch (err) {
    return NextResponse.json({ error: err.message || 'Could not enroll products in promotion.' }, { status: 500 });
  }
}
