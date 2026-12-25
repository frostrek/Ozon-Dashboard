import { NextResponse } from 'next/server';
import { prisma } from '../../../../../lib/prisma';
import { bumpProductsCache, productWhere } from '../../../../../lib/products/listProducts';
import { requireApiSession, resolveAccountScope } from '../../../../../lib/rbac';
import { recordAuditLog } from '../../../../../lib/audit/recordAuditLog';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

function computeNewPrice(currentPrice, mode, value) {
  const base = Number(currentPrice) || 0;
  if (base <= 0) return null;
  const delta = Number(value);
  if (!Number.isFinite(delta)) return null;
  const next = mode === 'fixed' ? base + delta : base * (1 + delta / 100);
  const rounded = Math.round(next * 100) / 100;
  return rounded > 0 ? rounded : null;
}

export async function POST(request) {
  const { session, response } = await requireApiSession('products');
  if (response) return response;

  try {
    const body = await request.json().catch(() => ({}));
    const mode = body.mode === 'fixed' ? 'fixed' : 'percent';
    const value = Number(body.value);
    if (!Number.isFinite(value) || value === 0) {
      return NextResponse.json({ error: 'Enter a non-zero price adjustment.' }, { status: 400 });
    }

    const ids = Array.isArray(body.ids)
      ? [...new Set(body.ids.map((id) => String(id || '').trim()).filter(Boolean))]
      : [];

    let where;
    if (ids.length > 0) {
      where = Array.isArray(session.allowedAccountIds)
        ? { id: { in: ids }, account_id: { in: session.allowedAccountIds } }
        : { id: { in: ids } };
    } else {
      const filter = body.filter && typeof body.filter === 'object' ? body.filter : {};
      const scope = resolveAccountScope(session, filter.account || 'all');
      if (!scope.ok) return NextResponse.json({ error: scope.error }, { status: scope.status });
      where = productWhere({
        tab: filter.tab || 'ALL',
        account: scope.filter || 'all',
        list: filter.list || 'all',
        q: filter.q || '',
      });
    }

    const products = await prisma.product.findMany({
      where,
      select: {
        id: true,
        account_id: true,
        sku: true,
        price: true,
        old_price: true,
        currency: true,
        account: {
          select: { id: true, name: true, client_id: true, api_key: true },
        },
      },
    });

    if (!products.length) {
      return NextResponse.json({ error: 'No matching products found.' }, { status: 404 });
    }

    // Group by Ozon seller account
    const byAccount = new Map();
    for (const product of products) {
      if (!product.account?.client_id || !product.account?.api_key) continue;
      const newPrice = computeNewPrice(product.price, mode, value);
      if (newPrice == null) continue;
      if (!byAccount.has(product.account_id)) {
        byAccount.set(product.account_id, { account: product.account, items: [] });
      }
      byAccount.get(product.account_id).items.push({ product, newPrice });
    }

    let updatedCount = 0;
    let failedCount = 0;
    const errors = [];
    const accountNames = new Set();

    for (const { account, items } of byAccount.values()) {
      accountNames.add(account.name || account.id);
      const headers = {
        'Client-Id': account.client_id,
        'Api-Key': account.api_key,
        'Content-Type': 'application/json',
      };

      // Ozon /v1/product/import/prices accepts up to 1000, batch at 100 for reliability
      for (let i = 0; i < items.length; i += 100) {
        const chunk = items.slice(i, i + 100);
        const payload = {
          prices: chunk.map(({ product, newPrice }) => ({
            offer_id: product.sku,
            price: String(newPrice),
            old_price: String(product.old_price || 0),
            currency_code: product.currency || 'USD',
          })),
        };

        const ozonRes = await fetch('https://api-seller.ozon.ru/v1/product/import/prices', {
          method: 'POST',
          headers,
          body: JSON.stringify(payload),
        });
        const ozonData = await ozonRes.json().catch(() => ({}));
        const results = Array.isArray(ozonData?.result) ? ozonData.result : [];
        const byOffer = new Map(results.map((r) => [String(r.offer_id || ''), r]));

        const dbUpdates = [];
        for (const { product, newPrice } of chunk) {
          const r = byOffer.get(String(product.sku || ''));
          if (ozonRes.ok && r?.updated) {
            updatedCount += 1;
            dbUpdates.push(
              prisma.product.update({
                where: { id: product.id },
                data: { price: newPrice },
              }),
            );
          } else {
            failedCount += 1;
            if (errors.length < 10) {
              errors.push(`${product.sku}: ${r?.errors?.[0]?.message || ozonData?.message || 'Ozon rejected price'}`);
            }
          }
        }

        if (dbUpdates.length > 0) {
          await prisma.$transaction(dbUpdates);
        }
      }
    }

    if (updatedCount > 0) {
      bumpProductsCache();
      await recordAuditLog({
        session,
        request,
        category: 'PRODUCTS',
        action: 'Bulk updated product prices',
        summary: `Applied ${mode === 'percent' ? `${value > 0 ? '+' : ''}${value}%` : `${value > 0 ? '+' : ''}${value}`} price update: ${updatedCount} updated on Ozon, ${failedCount} failed.`,
        accountName: [...accountNames].join(', ') || null,
        metadata: { mode, value, updatedCount, failedCount },
      });
    }

    return NextResponse.json({
      ok: true,
      updated: updatedCount,
      failed: failedCount,
      total: products.length,
      errors,
    });
  } catch (error) {
    return NextResponse.json({ error: error?.message || 'Bulk price update failed.' }, { status: 500 });
  }
}
