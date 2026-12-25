import { NextResponse } from 'next/server';
import { getMongoDb } from '../../../../lib/mongo';

export const dynamic = 'force-dynamic';

function maskKey(key) {
  const s = String(key || '').trim();
  if (s.length <= 8) return '••••••••';
  return `${s.slice(0, 4)}••••${s.slice(-4)}`;
}

function getEnvKeys() {
  const raw = [process.env.SCRAPER_API_KEYS, process.env.SCRAPER_API_KEY].filter(Boolean).join(',');
  return [...new Set(raw.split(/[\s,;]+/).map((k) => k.trim()).filter(Boolean))];
}

async function fetchKeyCredits(key) {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    const res = await fetch(`https://api.scraperapi.com/account?api_key=${encodeURIComponent(key)}`, {
      signal: controller.signal,
      cache: 'no-store',
    });
    clearTimeout(timer);
    if (!res.ok) return { error: `HTTP ${res.status}`, remaining: null, limit: null };
    const data = await res.json();
    const limit = Number(data?.requestLimit ?? 0);
    const used = Number(data?.requestCount ?? 0);
    return {
      remaining: Math.max(0, limit - used),
      limit,
      used,
      error: null,
    };
  } catch {
    return { error: 'Timeout', remaining: null, limit: null };
  }
}

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url);
    const checkCredits = searchParams.get('credits') !== '0';

    const db = await getMongoDb();
    const [docs, activeSetting] = await Promise.all([
      db.collection('scraper_api_keys').find({}).sort({ addedAt: -1 }).toArray(),
      db.collection('scraper_api_settings').findOne({ _id: 'active' }),
    ]);

    const rawKeys = [
      ...docs.map((d) => ({
        id: String(d._id),
        rawKey: String(d.key || '').trim(),
        label: d.label || 'Team Key',
        source: 'ui',
        addedAt: d.addedAt || null,
      })),
      ...getEnvKeys().map((k, idx) => ({
        id: `env-${idx}`,
        rawKey: k,
        label: `Server .env #${idx + 1}`,
        source: 'env',
        addedAt: null,
      })),
    ];

    const creditsList = checkCredits
      ? await Promise.all(rawKeys.map((item) => fetchKeyCredits(item.rawKey)))
      : rawKeys.map(() => null);

    const keys = rawKeys.map((item, idx) => ({
      id: item.id,
      masked: maskKey(item.rawKey),
      label: item.label,
      source: item.source,
      addedAt: item.addedAt,
      credits: creditsList[idx],
    }));

    return NextResponse.json({
      keys,
      selectedKeyId: activeSetting?.selectedKeyId || 'auto',
    });
  } catch (error) {
    return NextResponse.json({ error: error.message || 'Could not load ScraperAPI keys.' }, { status: 500 });
  }
}

export async function POST(request) {
  try {
    const body = await request.json().catch(() => ({}));
    const rawKey = String(body.key || '').trim();
    const label = String(body.label || '').trim() || 'Team Key';

    if (!rawKey || rawKey.length < 10 || /\s/.test(rawKey)) {
      return NextResponse.json({ error: 'Please enter a valid ScraperAPI key.' }, { status: 400 });
    }

    const db = await getMongoDb();
    const existing = await db.collection('scraper_api_keys').findOne({ key: rawKey });
    if (existing) {
      return NextResponse.json({ error: 'This ScraperAPI key is already added.' }, { status: 409 });
    }

    await db.collection('scraper_api_keys').insertOne({
      key: rawKey,
      label,
      addedAt: new Date().toISOString(),
    });

    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json({ error: error.message || 'Could not save ScraperAPI key.' }, { status: 500 });
  }
}

export async function PATCH(request) {
  try {
    const body = await request.json().catch(() => ({}));
    const selectedKeyId = String(body.selectedKeyId || 'auto').trim() || 'auto';
    const db = await getMongoDb();
    await db.collection('scraper_api_settings').updateOne(
      { _id: 'active' },
      { $set: { selectedKeyId, updatedAt: new Date().toISOString() } },
      { upsert: true }
    );
    return NextResponse.json({ ok: true, selectedKeyId });
  } catch (error) {
    return NextResponse.json({ error: error.message || 'Could not update selected ScraperAPI key.' }, { status: 500 });
  }
}

export async function DELETE(request) {
  try {
    const { searchParams } = new URL(request.url);
    const id = String(searchParams.get('id') || '').trim();
    if (!id || id.startsWith('env-')) {
      return NextResponse.json({ error: 'Only keys added from the dashboard can be removed here.' }, { status: 400 });
    }

    const { ObjectId } = await import('mongodb');
    const db = await getMongoDb();
    await db.collection('scraper_api_keys').deleteOne({ _id: new ObjectId(id) });

    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json({ error: error.message || 'Could not remove ScraperAPI key.' }, { status: 500 });
  }
}
