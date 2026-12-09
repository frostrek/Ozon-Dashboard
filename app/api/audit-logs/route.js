import { NextResponse } from 'next/server';
import { prisma } from '../../../lib/prisma';
import { requireApiSession } from '../../../lib/rbac';

export const dynamic = 'force-dynamic';

const IST_OFFSET_MS = 330 * 60 * 1000;

function dateStartFor(range) {
  if (range === 'all') return null;
  const nowIst = new Date(Date.now() + IST_OFFSET_MS);
  const daysBack = range === '7d' ? 7 : 0;
  const utcMidnight = Date.UTC(
    nowIst.getUTCFullYear(),
    nowIst.getUTCMonth(),
    nowIst.getUTCDate() - daysBack,
    0,
    0,
    0,
    0,
  );
  return new Date(utcMidnight - IST_OFFSET_MS);
}

export async function GET(request) {
  const { response } = await requireApiSession('admin');
  if (response) return response;

  try {
    const url = new URL(request.url);
    const page = Math.max(1, Number(url.searchParams.get('page')) || 1);
    const pageSize = Math.min(50, Math.max(10, Number(url.searchParams.get('pageSize')) || 25));
    const category = String(url.searchParams.get('category') || 'ALL').toUpperCase();
    const actor = String(url.searchParams.get('actor') || 'all').trim();
    const dateRange = String(url.searchParams.get('date') || '7d').toLowerCase();
    const q = String(url.searchParams.get('q') || '').trim();

    const where = {};
    if (category && category !== 'ALL') where.category = category;
    if (actor && actor !== 'all') where.actor_email = actor;

    const start = dateStartFor(dateRange);
    if (start) where.created_at = { gte: start };

    if (q) {
      where.OR = [
        { actor_name: { contains: q, mode: 'insensitive' } },
        { actor_email: { contains: q, mode: 'insensitive' } },
        { action: { contains: q, mode: 'insensitive' } },
        { summary: { contains: q, mode: 'insensitive' } },
        { account_name: { contains: q, mode: 'insensitive' } },
      ];
    }

    const [total, logs, actorRows, categoryCounts] = await Promise.all([
      prisma.activityAuditLog.count({ where }),
      prisma.activityAuditLog.findMany({
        where,
        orderBy: { created_at: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      prisma.activityAuditLog.findMany({
        distinct: ['actor_email'],
        select: { actor_email: true, actor_name: true },
        orderBy: { actor_name: 'asc' },
        take: 100,
      }),
      prisma.activityAuditLog.groupBy({
        by: ['category'],
        where: start ? { created_at: { gte: start } } : {},
        _count: { _all: true },
      }),
    ]);

    const stats = { total: 0, DOWNLOAD: 0, ORDERS: 0, PRODUCTS: 0, SCRAPING: 0, TEAM: 0, AUTH: 0 };
    for (const row of categoryCounts) {
      const n = Number(row._count?._all ?? 0);
      stats.total += n;
      if (stats[row.category] !== undefined) stats[row.category] = n;
    }

    return NextResponse.json({
      logs,
      total,
      page,
      pageSize,
      actors: actorRows,
      stats,
    });
  } catch (error) {
    return NextResponse.json({ error: error?.message || 'Could not load audit logs.' }, { status: 500 });
  }
}
