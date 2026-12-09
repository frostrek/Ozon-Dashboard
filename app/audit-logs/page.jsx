import { redirect } from 'next/navigation';
import { prisma } from '../../lib/prisma';
import { getServerSession } from '../../lib/rbac';
import { toPlain } from '../../lib/toPlain';
import AuditLogsClient from './AuditLogsClient';
import FriendlyError from '../components/FriendlyError';

export const dynamic = 'force-dynamic';

const IST_OFFSET_MS = 330 * 60 * 1000;

export default async function AuditLogsPage() {
  const session = await getServerSession();
  if (!session) redirect('/login');
  if (!session.isAdmin) redirect('/');

  try {
    const nowIst = new Date(Date.now() + IST_OFFSET_MS);
    const weekStart = new Date(
      Date.UTC(nowIst.getUTCFullYear(), nowIst.getUTCMonth(), nowIst.getUTCDate() - 7, 0, 0, 0, 0) - IST_OFFSET_MS,
    );
    const where = { created_at: { gte: weekStart } };

    const [total, logs, actorRows, categoryCounts] = await Promise.all([
      prisma.activityAuditLog.count({ where }),
      prisma.activityAuditLog.findMany({
        where,
        orderBy: { created_at: 'desc' },
        take: 25,
      }),
      prisma.activityAuditLog.findMany({
        distinct: ['actor_email'],
        select: { actor_email: true, actor_name: true },
        orderBy: { actor_name: 'asc' },
        take: 100,
      }),
      prisma.activityAuditLog.groupBy({
        by: ['category'],
        where,
        _count: { _all: true },
      }),
    ]);

    const stats = { total: 0, DOWNLOAD: 0, ORDERS: 0, PRODUCTS: 0, SCRAPING: 0, TEAM: 0, AUTH: 0 };
    for (const row of categoryCounts) {
      const n = Number(row._count?._all ?? 0);
      stats.total += n;
      if (stats[row.category] !== undefined) stats[row.category] = n;
    }

    return (
      <AuditLogsClient
        initialLogs={toPlain(logs)}
        initialTotal={total}
        initialActors={toPlain(actorRows)}
        initialStats={stats}
      />
    );
  } catch (error) {
    console.error('[audit-logs-page]', error);
    return (
      <FriendlyError
        kind="page"
        message={error?.message || 'Audit Logs could not be loaded.'}
        digest={error?.digest ? String(error.digest) : ''}
      />
    );
  }
}
