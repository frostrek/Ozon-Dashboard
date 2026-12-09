import { getLatestNotificationCursor, listOrderNotifications } from '../../../../lib/notifications/orderNotifications';
import { getNotifLastSeenMs } from '../../../../lib/notifications/readState';
import { requireApiSession } from '../../../../lib/rbac';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request) {
  const { session, response } = await requireApiSession('orders');
  if (response) return response;
  const allowedAccountIds = session.allowedAccountIds;

  const encoder = new TextEncoder();
  let closed = false;
  let pollTimer = null;
  let keepaliveTimer = null;
  let lastCursor = '';

  const stream = new ReadableStream({
    async start(controller) {
      const send = (event, payload) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`));
        } catch {
          closed = true;
        }
      };

      const cleanup = () => {
        closed = true;
        if (pollTimer) clearInterval(pollTimer);
        if (keepaliveTimer) clearInterval(keepaliveTimer);
        try {
          controller.close();
        } catch {}
      };

      request.signal?.addEventListener('abort', cleanup);

      try {
        const [initial, lastSeenMs] = await Promise.all([
          listOrderNotifications(35, allowedAccountIds),
          getNotifLastSeenMs(session),
        ]);
        lastCursor = initial.latestCursor;
        send('init', { ...initial, lastSeenMs });
      } catch {
        send('init', { notifications: [], latestCursor: '', lastSeenMs: Date.now() - 24 * 60 * 60 * 1000 });
      }

      pollTimer = setInterval(async () => {
        if (closed) return;
        try {
          const cursor = await getLatestNotificationCursor(allowedAccountIds);
          if (cursor && cursor !== lastCursor) {
            const [fresh, lastSeenMs] = await Promise.all([
              listOrderNotifications(35, allowedAccountIds),
              getNotifLastSeenMs(session),
            ]);
            lastCursor = fresh.latestCursor || cursor;
            send('update', { ...fresh, lastSeenMs });
          }
        } catch {
          // Ignore transient DB poll errors; next tick retries cleanly.
        }
      }, 4000);

      keepaliveTimer = setInterval(() => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(': keepalive\n\n'));
        } catch {
          cleanup();
        }
      }, 20000);
    },
    cancel() {
      closed = true;
      if (pollTimer) clearInterval(pollTimer);
      if (keepaliveTimer) clearInterval(keepaliveTimer);
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
