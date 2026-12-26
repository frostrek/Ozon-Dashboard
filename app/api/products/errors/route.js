import { NextResponse } from 'next/server';
import { prisma } from '../../../../lib/prisma';
import { requireApiSession, resolveAccountScope } from '../../../../lib/rbac';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  const { session, response } = await requireApiSession('products');
  if (response) return response;

  try {
    const url = new URL(request.url);
    const accountId = url.searchParams.get('accountId') || 'all';
    const scope = resolveAccountScope(session, accountId);
    if (!scope.ok) return NextResponse.json({ error: scope.error }, { status: scope.status });

    const where = {
      OR: [
        { status: { in: ['failed', 'error', 'declined'] } },
        { moderate_status: { in: ['declined', 'failed', 'error'] } },
        { validation_status: { in: ['fail', 'failed', 'error'] } },
      ],
    };
    if (scope.filter && scope.filter !== 'all') {
      where.account_id = String(scope.filter);
    }

    const [rows, accounts] = await Promise.all([
      prisma.product.findMany({
        where,
        select: {
          id: true,
          account_id: true,
          ozon_id: true,
          sku: true,
          name: true,
          status: true,
          status_name: true,
          moderate_status: true,
          validation_status: true,
          price: true,
          stock: true,
        },
        orderBy: { updated_at: 'desc' },
        take: 150,
      }),
      prisma.account.findMany({ select: { id: true, name: true } }),
    ]);

    const accMap = Object.fromEntries(accounts.map((a) => [a.id, a.name]));
    return NextResponse.json({
      rows: rows.map((r) => ({
        ...r,
        accountName: accMap[r.account_id] || r.account_id,
      })),
    });
  } catch (err) {
    return NextResponse.json({ error: err.message || 'Could not load product errors.' }, { status: 500 });
  }
}
