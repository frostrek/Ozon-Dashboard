import { NextResponse } from 'next/server';
import { listProductsPage, productTabCounts, PRODUCT_PAGE_SIZE } from '../../../lib/products/listProducts';
import { requireApiSession, resolveAccountScope } from '../../../lib/rbac';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  const { session, response } = await requireApiSession('products');
  if (response) return response;

  const url = new URL(request.url);
  const page = Number(url.searchParams.get('page')) || 1;
  const pageSize = Number(url.searchParams.get('pageSize')) || PRODUCT_PAGE_SIZE;
  const tab = url.searchParams.get('tab') || 'ALL';
  const scope = resolveAccountScope(session, url.searchParams.get('account') || 'all');
  if (!scope.ok) return NextResponse.json({ error: scope.error }, { status: scope.status });
  const account = scope.filter || 'all';
  const list = url.searchParams.get('list') || 'all';
  const q = url.searchParams.get('q') || '';
  const includeCounts = url.searchParams.get('includeCounts') === 'true';

  try {
    if (includeCounts) {
      const [data, counts] = await Promise.all([
        listProductsPage({ page, pageSize, tab, account, list, q }),
        productTabCounts(account),
      ]);
      return NextResponse.json({ ...data, counts });
    }

    const data = await listProductsPage({ page, pageSize, tab, account, list, q });
    return NextResponse.json(data);
  } catch (error) {
    return NextResponse.json({ error: error.message || 'Products could not be loaded.' }, { status: 500 });
  }
}
