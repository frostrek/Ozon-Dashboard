import { NextResponse } from 'next/server';
import { orderStatusCounts } from '../../../../lib/orders/listOrders';
import { requireApiSession, resolveAccountScope } from '../../../../lib/rbac';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  const { session, response } = await requireApiSession('orders');
  if (response) return response;

  try {
    const url = new URL(request.url);
    const scope = resolveAccountScope(session, url.searchParams.get('account') || 'all');
    if (!scope.ok) return NextResponse.json({ error: scope.error }, { status: scope.status });

    const counts = await orderStatusCounts(scope.filter || 'all');
    return NextResponse.json({
      counts: counts || {},
      pending: (counts?.AWAITING_PACKAGING || 0) + (counts?.AWAITING_DELIVERY || 0),
      total: counts?._total || 0,
    });
  } catch (error) {
    return NextResponse.json({ counts: {}, pending: 0, total: 0 });
  }
}

