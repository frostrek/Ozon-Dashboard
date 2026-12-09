import { NextResponse } from 'next/server';
import { productTabCounts } from '../../../../lib/products/listProducts';
import { requireApiSession, resolveAccountScope } from '../../../../lib/rbac';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  const { session, response } = await requireApiSession('products');
  if (response) return response;

  const url = new URL(request.url);
  const scope = resolveAccountScope(session, url.searchParams.get('account') || 'all');
  if (!scope.ok) return NextResponse.json({ error: scope.error }, { status: scope.status });

  try {
    const counts = await productTabCounts(scope.filter || 'all');
    return NextResponse.json({ counts });
  } catch (error) {
    return NextResponse.json({ counts: {} });
  }
}

