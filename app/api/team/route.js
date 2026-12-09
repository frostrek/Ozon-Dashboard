import { NextResponse } from 'next/server';
import { prisma } from '../../../lib/prisma';
import { requireApiSession } from '../../../lib/rbac';

export const dynamic = 'force-dynamic';

export async function GET() {
  const { response } = await requireApiSession('admin');
  if (response) return response;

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

  return NextResponse.json({ users, invites, accounts });
}
