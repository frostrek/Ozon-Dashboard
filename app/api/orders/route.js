import { NextResponse } from 'next/server';
import { listOrdersPage, orderStatusCounts, ORDER_PAGE_SIZE } from '../../../lib/orders/listOrders';
import { requireApiSession, resolveAccountScope } from '../../../lib/rbac';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  const { session, response } = await requireApiSession('orders');
  if (response) return response;

  const url = new URL(request.url);
  try {
    const page = Number(url.searchParams.get('page')) || 1;
    const pageSize = Number(url.searchParams.get('pageSize')) || ORDER_PAGE_SIZE;
    const status = url.searchParams.get('status') || 'ALL';
    const scope = resolveAccountScope(session, url.searchParams.get('account') || 'all');
    if (!scope.ok) return NextResponse.json({ error: scope.error }, { status: scope.status });
    const account = scope.filter || 'all';
    const date = url.searchParams.get('date') || 'all';
    const from = url.searchParams.get('from') || '';
    const to = url.searchParams.get('to') || '';
    const fromTime = url.searchParams.get('fromTime') || '';
    const toTime = url.searchParams.get('toTime') || '';
    const q = url.searchParams.get('q') || '';
    const [data, statusCounts] = await Promise.all([
      listOrdersPage({ page, pageSize, status, account, date, from, to, fromTime, toTime, q }),
      page === 1 ? orderStatusCounts(account) : Promise.resolve(null),
    ]);
    return NextResponse.json(statusCounts ? { ...data, statusCounts } : data);
  } catch (error) {
    return NextResponse.json({ error: error.message || 'Orders could not be loaded.' }, { status: 500 });
  }
}
