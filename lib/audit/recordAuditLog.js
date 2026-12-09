import { prisma } from '../prisma';

function extractIp(request) {
  if (!request?.headers) return null;
  const fwd = request.headers.get('x-forwarded-for');
  if (fwd) return fwd.split(',')[0].trim() || null;
  const realIp = request.headers.get('x-real-ip');
  return realIp ? realIp.trim() : null;
}

/**
 * Records a human-readable activity audit log entry.
 * Never throws so it cannot disrupt primary user actions.
 */
export async function recordAuditLog({
  session = null,
  actor = null,
  request = null,
  category = 'SYSTEM',
  action = '',
  summary = '',
  accountName = null,
  metadata = null,
}) {
  try {
    const resolvedActor = actor || session || {};
    const actorId = String(resolvedActor.uid || resolvedActor.id || 'system');
    const actorName = String(resolvedActor.name || 'Admin');
    const actorEmail = String(resolvedActor.email || resolvedActor.uid || 'admin');
    const actorRole = resolvedActor.role === 'SUPER_ADMIN' || resolvedActor.isAdmin ? 'SUPER_ADMIN' : 'MEMBER';

    await prisma.activityAuditLog.create({
      data: {
        actor_id: actorId,
        actor_name: actorName,
        actor_email: actorEmail,
        actor_role: actorRole,
        category: String(category || 'SYSTEM').toUpperCase(),
        action: String(action || 'Action').slice(0, 140),
        summary: String(summary || action || '').slice(0, 500),
        account_name: accountName ? String(accountName).slice(0, 200) : null,
        metadata_json: metadata ? JSON.stringify(metadata) : null,
        ip_address: extractIp(request),
      },
    });
  } catch (err) {
    console.warn('[audit-log] Failed to record:', err?.message || err);
  }
}

export function formatPostingSample(postings = [], limit = 3) {
  const unique = [...new Set((postings || []).filter(Boolean).map(String))];
  if (!unique.length) return '';
  if (unique.length <= limit) return unique.join(', ');
  return `${unique.slice(0, limit).join(', ')} (+${unique.length - limit} more)`;
}
