import { NextResponse } from 'next/server';
import { prisma } from '../../../../lib/prisma';
import { orderWhere } from '../../../../lib/orders/listOrders';
import { buildShipmentWorkbook, fetchUsdToInrRate } from '../../../../lib/orders/shipmentExcel';
import { translateBulk } from '../../../../lib/labels/utils/translate';
import { requireApiSession, resolveAccountScope } from '../../../../lib/rbac';
import { recordAuditLog, formatPostingSample } from '../../../../lib/audit/recordAuditLog';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const hasRussian = (str) => typeof str === 'string' && /[а-яА-ЯёЁ]/.test(str);

async function translateOrdersForExcel(orders) {
  const textsToTranslate = new Set();
  for (const order of orders) {
    if (hasRussian(order?.customer?.name)) textsToTranslate.add(order.customer.name.trim());
    if (hasRussian(order?.customer?.address?.address_tail)) textsToTranslate.add(order.customer.address.address_tail.trim());
    if (hasRussian(order?.customer?.address?.city)) textsToTranslate.add(order.customer.address.city.trim());
    if (hasRussian(order?.financial_data?.cluster_to)) textsToTranslate.add(order.financial_data.cluster_to.trim());
    if (hasRussian(order?.addressee?.name)) textsToTranslate.add(order.addressee.name.trim());
    for (const product of order?.products || []) {
      if (hasRussian(product?.name)) textsToTranslate.add(product.name.trim());
    }
  }

  if (textsToTranslate.size === 0) return orders;

  const uniqueTexts = [...textsToTranslate];
  const transMap = new Map();
  try {
    const translations = await translateBulk(uniqueTexts);
    uniqueTexts.forEach((orig, idx) => {
      if (translations[idx]) transMap.set(orig, translations[idx]);
    });
  } catch (err) {
    console.warn('[orders/excel] Translation warning:', err.message);
    return orders;
  }

  const swap = (val) => {
    const s = String(val || '').trim();
    return (s && transMap.get(s)) || val;
  };

  return orders.map((order) => ({
    ...order,
    customer: order.customer
      ? {
          ...order.customer,
          name: swap(order.customer.name),
          address: order.customer.address
            ? {
                ...order.customer.address,
                address_tail: swap(order.customer.address.address_tail),
                city: swap(order.customer.address.city),
              }
            : order.customer.address,
        }
      : order.customer,
    addressee: order.addressee
      ? { ...order.addressee, name: swap(order.addressee.name) }
      : order.addressee,
    financial_data: order.financial_data
      ? { ...order.financial_data, cluster_to: swap(order.financial_data.cluster_to) }
      : order.financial_data,
    products: Array.isArray(order.products)
      ? order.products.map((p) => ({ ...p, name: swap(p.name) }))
      : order.products,
  }));
}

export async function POST(request) {
  const { session, response } = await requireApiSession('orders');
  if (response) return response;

  const body = await request.json().catch(() => ({}));
  const ids = [...new Set((Array.isArray(body.ids) ? body.ids : []).map((id) => String(id || '').trim()).filter(Boolean))];

  let rows = [];
  if (ids.length > 0) {
    const scopeWhere = Array.isArray(session.allowedAccountIds)
      ? { id: { in: ids }, account_id: { in: session.allowedAccountIds } }
      : { id: { in: ids } };
    rows = await prisma.order.findMany({
      where: scopeWhere,
      select: { id: true, raw_json: true },
    });
    const byId = new Map(rows.map((row) => [row.id, row]));
    rows = ids.map((id) => byId.get(id)).filter(Boolean);
  } else if (body.filter && typeof body.filter === 'object') {
    const scope = resolveAccountScope(session, body.filter.account || 'all');
    if (!scope.ok) return NextResponse.json({ error: scope.error }, { status: scope.status });
    const where = orderWhere({ ...body.filter, account: scope.filter || 'all' });
    rows = await prisma.order.findMany({
      where,
      select: { id: true, raw_json: true },
      orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
    });
  } else {
    return NextResponse.json({ error: 'No orders match this filter.' }, { status: 400 });
  }

  const orders = [];
  for (const row of rows) {
    if (!row?.raw_json) continue;
    try {
      orders.push(JSON.parse(row.raw_json));
    } catch {
      // Skip a row whose stored order data cannot be read.
    }
  }
  if (!orders.length) {
    return NextResponse.json({ error: 'These orders have no saved details to export.' }, { status: 400 });
  }

  const translatedOrders = await translateOrdersForExcel(orders);
  const rate = await fetchUsdToInrRate();
  const buffer = await buildShipmentWorkbook(translatedOrders, rate);
  const postings = orders.map((o) => o?.posting_number).filter(Boolean);
  await recordAuditLog({
    session,
    request,
    category: 'DOWNLOAD',
    action: 'Downloaded Orders Excel (.xlsx)',
    summary: `Exported ${orders.length} order${orders.length === 1 ? '' : 's'} to Excel (${formatPostingSample(postings) || 'filtered list'}).`,
    metadata: { count: orders.length, postings: postings.slice(0, 20) },
  });
  return new NextResponse(buffer, {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': 'attachment; filename="orders.xlsx"',
      'Cache-Control': 'no-store',
    },
  });
}
