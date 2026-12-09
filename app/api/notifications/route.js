import { NextResponse } from 'next/server';
import { listOrderNotifications } from '../../../lib/notifications/orderNotifications';
import { getNotifLastSeenMs } from '../../../lib/notifications/readState';
import { requireApiSession } from '../../../lib/rbac';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  const { session, response } = await requireApiSession('orders');
  if (response) return response;

  try {
    const url = new URL(request.url);
    const limit = Math.min(60, Math.max(5, Number(url.searchParams.get('limit')) || 35));
    const [data, lastSeenMs] = await Promise.all([
      listOrderNotifications(limit, session.allowedAccountIds),
      getNotifLastSeenMs(session),
    ]);
    return NextResponse.json({ ...data, lastSeenMs });
  } catch (error) {
    return NextResponse.json(
      { notifications: [], latestCursor: '', error: error.message || 'Could not load notifications.' },
      { status: 500 },
    );
  }
}
