import { NextResponse } from 'next/server';
import { prisma } from '../../../../lib/prisma';
import { syncOrdersFromOzon } from '../../../../lib/orders/syncOrders';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

export async function GET() {
  try {
    const latest = await prisma.order.findFirst({
      orderBy: { updated_at: 'desc' },
      select: { updated_at: true },
    });
    return NextResponse.json({
      lastOrderUpdate: latest?.updated_at || null,
    });
  } catch (error) {
    return NextResponse.json({ error: error.message || 'Could not check order sync status.' }, { status: 500 });
  }
}

export async function POST(request) {
  const body = await request.json().catch(() => ({}));
  try {
    const result = await syncOrdersFromOzon({
      accountId: body.accountId || 'all',
      mode: body.mode === 'historical' ? 'historical' : 'current',
      from: body.from || '',
      to: body.to || '',
      fromTime: body.fromTime || '',
      toTime: body.toTime || '',
    });
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json({ error: error.message || 'Order sync failed.' }, { status: 500 });
  }
}
