import { prisma } from '../prisma';
import { getMongoDb } from '../mongo';

const PREFS_COL = 'app_user_prefs';

export async function getNotifLastSeenMs(session) {
  const fallback = Date.now() - 24 * 60 * 60 * 1000;
  if (!session?.uid) return fallback;
  try {
    if (session.uid === 'env-admin') {
      const db = await getMongoDb();
      const doc = await db.collection(PREFS_COL).findOne({ _id: 'env-admin' });
      const ts = doc?.last_notif_seen_at ? new Date(doc.last_notif_seen_at).getTime() : 0;
      return Number.isFinite(ts) && ts > 0 ? ts : fallback;
    }
    const user = await prisma.user.findUnique({
      where: { id: session.uid },
      select: { last_notif_seen_at: true },
    });
    const ts = user?.last_notif_seen_at ? new Date(user.last_notif_seen_at).getTime() : 0;
    return Number.isFinite(ts) && ts > 0 ? ts : fallback;
  } catch {
    return fallback;
  }
}

export async function setNotifLastSeenMs(session, seenAtMs) {
  const safeMs = Number.isFinite(Number(seenAtMs)) && Number(seenAtMs) > 0
    ? Number(seenAtMs)
    : Date.now();
  const date = new Date(safeMs);
  if (!session?.uid) return safeMs;

  if (session.uid === 'env-admin') {
    const db = await getMongoDb();
    await db.collection(PREFS_COL).updateOne(
      { _id: 'env-admin' },
      { $set: { last_notif_seen_at: date.toISOString(), updated_at: new Date().toISOString() } },
      { upsert: true },
    );
    return safeMs;
  }

  await prisma.user.update({
    where: { id: session.uid },
    data: { last_notif_seen_at: date },
  });
  return safeMs;
}
