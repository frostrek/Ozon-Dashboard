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

export async function GET() {
  try {
    const db = await getMongoDb();
    const docs = await db
      .collection('scraper_api_keys')
      .find({})
      .sort({ addedAt: -1 })
      .toArray();

    const uiKeys = docs.map((d) => ({
      id: String(d._id),
      masked: maskKey(d.key),
      label: d.label || 'Team Key',
      source: 'ui',
      addedAt: d.addedAt || null,
    }));

    const envKeys = getEnvKeys().map((k, idx) => ({
      id: `env-${idx}`,
      masked: maskKey(k),
      label: `Server .env #${idx + 1}`,
      source: 'env',
      addedAt: null,
    }));

    return NextResponse.json({ keys: [...uiKeys, ...envKeys] });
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
