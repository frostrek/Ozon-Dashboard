import { NextResponse } from 'next/server';
import { requireApiSession } from '../../../../lib/rbac';
import { setNotifLastSeenMs } from '../../../../lib/notifications/readState';

export const dynamic = 'force-dynamic';

export async function POST(request) {
  const { session, response } = await requireApiSession('orders');
  if (response) return response;

  try {
    const body = await request.json().catch(() => ({}));
    const seenAt = await setNotifLastSeenMs(session, body.seenAt);
    return NextResponse.json({ lastSeenMs: seenAt });
  } catch (error) {
    return NextResponse.json({ error: error?.message || 'Could not save notification state.' }, { status: 500 });
  }
}
