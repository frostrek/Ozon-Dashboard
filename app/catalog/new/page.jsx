import { redirect } from 'next/navigation';
import { prisma } from '../../../lib/prisma';
import { listCatalogRuns } from '../../../lib/catalog/listRuns';
import NewRunForm from './NewRunForm';
import FriendlyError from '../../components/FriendlyError';
import { toPlain } from '../../../lib/toPlain';
import { getServerSession, hasSectionAccess } from '../../../lib/rbac';

export const dynamic = 'force-dynamic';

export default async function NewCatalogRunPage() {
  const session = await getServerSession();
  if (!session) redirect('/login');
  if (!hasSectionAccess(session, 'scraping')) redirect('/');

  const accountWhere = Array.isArray(session.allowedAccountIds)
    ? { id: { in: session.allowedAccountIds } }
    : {};
  const [accounts, runs] = await Promise.all([
    prisma.account.findMany({
      where: accountWhere,
      orderBy: { name: 'asc' },
      select: { id: true, name: true },
    }),
    listCatalogRuns(),
  ]);
  const active = runs.find((run) => run.status === 'pending' || run.status === 'running');

  return (
    <div className="catalog-new-page">
      <p className="crumbs">
        <a href="/catalog">Product Scraping</a>
        <span>/</span>
        <strong>New Run</strong>
      </p>
      <header className="page-head" style={{ marginBottom: 20 }}>
        <h1>New Scraping Run</h1>
        <p className="page-lead">
          Configure your Amazon search, target Ozon category, and batch limits — then preview before pushing.
        </p>
      </header>
      {accounts.length === 0 ? (
        <FriendlyError kind="no-account" />
      ) : (
        <NewRunForm
          accounts={toPlain(accounts) || []}
          activeRun={active ? {
            runId: active.runId,
            accountId: active.accountId,
            accountName: active.accountName,
            title: active.keyword || active.asin || 'Catalog run',
          } : null}
        />
      )}
    </div>
  );
}
