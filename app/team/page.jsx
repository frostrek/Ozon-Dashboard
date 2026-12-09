import { redirect } from 'next/navigation';
import { prisma } from '../../lib/prisma';
import { getServerSession } from '../../lib/rbac';
import { toPlain } from '../../lib/toPlain';
import TeamClient from './TeamClient';
import FriendlyError from '../components/FriendlyError';

export const dynamic = 'force-dynamic';

export default async function TeamPage() {
  const session = await getServerSession();
  if (!session) redirect('/login');
  if (!session.isAdmin) redirect('/');

  try {
    const [users, invites, accounts] = await Promise.all([
      prisma.user.findMany({
        orderBy: { created_at: 'desc' },
        select: {
          id: true,
          email: true,
          name: true,
          role: true,
          active: true,
          account_ids: true,
          permissions: true,
          last_login_at: true,
          created_at: true,
        },
      }),
      prisma.userInvite.findMany({
        where: { accepted_at: null, expires_at: { gt: new Date() } },
        orderBy: { created_at: 'desc' },
        select: {
          id: true,
          email: true,
          name: true,
          role: true,
          account_ids: true,
          permissions: true,
          expires_at: true,
          created_at: true,
        },
      }),
      prisma.account.findMany({
        where: { active: true },
        orderBy: { name: 'asc' },
        select: { id: true, name: true },
      }),
    ]);

    return (
      <TeamClient
        initialUsers={toPlain(users)}
        initialInvites={toPlain(invites)}
        accounts={toPlain(accounts)}
      />
    );
  } catch (error) {
    console.error('[team-page]', error);
    return (
      <FriendlyError
        kind="page"
        message={error?.message || 'Team & Access could not be loaded.'}
        digest={error?.digest ? String(error.digest) : ''}
      />
    );
  }
}
