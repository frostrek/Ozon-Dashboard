import { NextResponse } from 'next/server';
import { prisma } from '../../../lib/prisma';
import { requireApiSession, resolveAccountScope } from '../../../lib/rbac';

export const dynamic = 'force-dynamic';

async function getOzonAccount(session, requestedAccountId) {
  const scope = resolveAccountScope(session, requestedAccountId || 'all');
  if (!scope.ok) return { error: scope.error, status: scope.status };
  const where = { active: true };
  if (scope.filter && scope.filter !== 'all') where.id = String(scope.filter);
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
    const type = url.searchParams.get('type') || 'questions';

    const { account, error, status } = await getOzonAccount(session, accountId);
    if (error) return NextResponse.json({ error }, { status });

    const headers = {
      'Client-Id': account.client_id,
      'Api-Key': account.api_key,
      'Content-Type': 'application/json',
    };

    const endpoint =
      type === 'reviews'
        ? 'https://api-seller.ozon.ru/v1/review/list'
        : 'https://api-seller.ozon.ru/v1/question/list';

    const body =
      type === 'reviews'
        ? { filter: { status: 'UNPROCESSED' }, limit: 50, sort_dir: 'DESC' }
        : { filter: { status: 'NEW' }, limit: 50 };

    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      cache: 'no-store',
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return NextResponse.json(
        { error: data?.message || `Ozon ${type} failed (HTTP ${res.status})` },
        { status: 502 }
      );
    }

    const items = type === 'reviews' ? (data?.reviews || []) : (data?.questions || []);
    return NextResponse.json({
      account: { id: account.id, name: account.name },
      type,
      items,
    });
  } catch (err) {
    return NextResponse.json({ error: err.message || 'Could not load reviews/questions.' }, { status: 500 });
  }
}

export async function POST(request) {
  const { session, response } = await requireApiSession('products');
  if (response) return response;

  try {
    const body = await request.json().catch(() => ({}));
    const { accountId, type, id, sku, text } = body;
    if (!id || !String(text || '').trim()) {
      return NextResponse.json({ error: 'Item ID and reply text are required.' }, { status: 400 });
    }

    const { account, error, status } = await getOzonAccount(session, accountId);
    if (error) return NextResponse.json({ error }, { status });

    const endpoint =
      type === 'reviews'
        ? 'https://api-seller.ozon.ru/v1/review/comment/create'
        : 'https://api-seller.ozon.ru/v1/question/answer/create';

    const payload =
      type === 'reviews'
        ? { review_id: String(id), text: String(text).trim(), mark_review_as_processed: true }
        : { question_id: String(id), sku: Number(sku), text: String(text).trim() };

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Client-Id': account.client_id,
        'Api-Key': account.api_key,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return NextResponse.json(
        { error: data?.message || `Ozon reply failed (HTTP ${res.status})` },
        { status: 502 }
      );
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json({ error: err.message || 'Could not send reply.' }, { status: 500 });
  }
}
