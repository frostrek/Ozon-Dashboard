import { prisma } from './prisma';
import { withCache } from './cache/upstash';

export async function accountNamesById(ids) {
  const unique = [...new Set((ids || []).map((id) => String(id || '')).filter(Boolean))];
  if (!unique.length) return {};
  const allNames = await withCache('accounts:names:v1', 120, async () => {
    const rows = await prisma.account.findMany({
      select: { id: true, name: true },
    });
    return Object.fromEntries(rows.map((row) => [row.id, row.name || 'Untitled account']));
  });
  const out = {};
  for (const id of unique) {
    if (allNames[id]) out[id] = allNames[id];
  }
  return out;
}
