import { createRequire } from 'node:module';
const require = createRequire(new URL('../package.json', import.meta.url));
const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();
const BASE_URL = 'https://api-seller.ozon.ru';

const OZON_STATUS_MAP = {
  awaiting_packaging: 'AWAITING_PACKAGING',
  awaiting_approve: 'AWAITING_PACKAGING',
  awaiting_deliver: 'AWAITING_DELIVERY',
  delivering: 'IN_TRANSIT',
  driver_pickup: 'IN_TRANSIT',
  delivered: 'DELIVERED',
  cancelled: 'CANCELLED',
  not_accepted: 'CANCELLED',
  cancelled_from_split: 'CANCELLED',
  arbitration: 'ARBITRATION',
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function ozonCall(url, body, headers, label) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(45_000),
      });
      if (res.status === 429 || res.status >= 500) {
        const wait = 2000 * (2 ** attempt);
        console.warn(`[${label}] HTTP ${res.status}, retrying in ${wait / 1000}s...`);
        await sleep(wait);
        continue;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.message || `HTTP ${res.status}`);
      }
      return data;
    } catch (err) {
      if (attempt === 4) throw err;
      await sleep(2000 * (attempt + 1));
    }
  }
}

async function fetchChunk(account, since, to, headers) {
  const postings = [];
  let cursor = '';
  let page = 0;
  while (true) {
    page += 1;
    const body = {
      dir: 'DESC',
      filter: {
        since: since.toISOString().replace(/\.\d{3}Z$/, 'Z'),
        to: to.toISOString().replace(/\.\d{3}Z$/, 'Z'),
      },
      limit: 100,
      with: { barcodes: true, financial_data: true, analytics_data: true },
    };
    if (cursor) body.cursor = cursor;

    const payload = await ozonCall(`${BASE_URL}/v4/posting/fbs/list`, body, headers, `${account.name} p${page}`);
    const data = payload.result ?? payload;
    const batch = Array.isArray(data.postings) ? data.postings : [];
    for (const row of batch) {
      if (row?.posting_number) postings.push(row);
    }
    cursor = data.cursor || '';
    if (!data.has_next || batch.length === 0 || !cursor) break;
    await sleep(250);
  }
  return postings;
}

async function main() {
  const accounts = await prisma.account.findMany({ where: { active: true } });
  const validAccounts = accounts.filter((a) => a.client_id && a.api_key);
  const CHUNK_DAYS = 30;
  const MAX_CHUNKS = 36; // Up to 3 years

  for (const account of validAccounts) {
    const headers = { 'Client-Id': String(account.client_id), 'Api-Key': account.api_key };
    const skuImages = new Map();
    let emptyChunks = 0;
    let accCreated = 0;
    let accUpdated = 0;
    let accSkipped = 0;

    console.log(`\n=== Backfilling ${account.name} ===`);
    const now = Date.now();

    for (let c = 0; c < MAX_CHUNKS; c += 1) {
      const to = new Date(now - c * CHUNK_DAYS * 86400_000);
      const since = new Date(now - (c + 1) * CHUNK_DAYS * 86400_000);
      const postings = await fetchChunk(account, since, to, headers);

      if (postings.length === 0) {
        emptyChunks += 1;
        console.log(`  [${since.toISOString().slice(0, 10)} .. ${to.toISOString().slice(0, 10)}] 0 orders (empty #${emptyChunks})`);
        if (emptyChunks >= 3) {
          console.log(`  Reached start of ${account.name} history.`);
          break;
        }
        continue;
      }
      emptyChunks = 0;

      // Enrich unseen SKUs with primary_image in batches of 50
      const newSkus = new Set();
      for (const order of postings) {
        for (const p of order.products || []) {
          if (p.sku && !skuImages.has(String(p.sku))) newSkus.add(Number(p.sku));
        }
      }
      const skuList = [...newSkus].filter((n) => !Number.isNaN(n));
      for (let i = 0; i < skuList.length; i += 50) {
        const batch = skuList.slice(i, i + 50);
        try {
          const info = await ozonCall(`${BASE_URL}/v3/product/info/list`, { sku: batch }, headers, `${account.name} imgs`);
          for (const item of info.items || info.result?.items || []) {
            const img = item.primary_image;
            const urls = Array.isArray(img)
              ? img.filter((u) => typeof u === 'string' && /^https?:\/\//i.test(u))
              : (typeof img === 'string' && /^https?:\/\//i.test(img) ? [img] : []);
            if (item.offer_id) skuImages.set(String(item.offer_id), { id: item.id, urls });
            for (const s of item.sources || []) {
              if (s?.sku) skuImages.set(String(s.sku), { id: item.id, urls });
            }
          }
          for (const s of batch) {
            if (!skuImages.has(String(s))) skuImages.set(String(s), { id: null, urls: [] });
          }
        } catch {
          // Non-fatal
        }
      }

      for (const order of postings) {
        for (const p of order.products || []) {
          const cached = skuImages.get(String(p.sku)) || skuImages.get(String(p.offer_id));
          if (cached) {
            if (cached.id != null) p.product_id = cached.id;
            if (cached.urls?.length) p.primary_image = cached.urls;
          }
        }
      }

      const existingRows = await prisma.order.findMany({
        where: {
          account_id: account.id,
          posting_number: { in: postings.map((o) => o.posting_number) },
        },
        select: { id: true, posting_number: true, status: true, raw_json: true },
      });
      const existingMap = new Map(existingRows.map((r) => [r.posting_number, r]));

      const BATCH = 15;
      for (let i = 0; i < postings.length; i += BATCH) {
        const slice = postings.slice(i, i + BATCH);
        await Promise.all(slice.map(async (order) => {
          const newStatus = OZON_STATUS_MAP[order.status] || 'AWAITING_PACKAGING';
          const pr = order.products?.[0] || {};
          const fp = order.financial_data?.products?.find(
            (x) => x.product_id == pr.offer_id || x.product_id == pr.product_id || x.product_id == pr.sku
          ) || order.financial_data?.products?.[0] || {};
          const price = parseFloat(fp.price || pr.price || 0) || 0;
          const currency = fp.currency_code || 'USD';
          const createdAt = order.in_process_at ? new Date(order.in_process_at) : new Date();
          const existing = existingMap.get(order.posting_number);

          if (existing) {
            if (existing.status === newStatus) {
              accSkipped += 1;
              return;
            }
            await prisma.order.update({
              where: { id: existing.id },
              data: {
                status: newStatus,
                raw_json: JSON.stringify(order),
                customer_name: order.customer?.name || null,
                original_price: price,
                original_currency: currency,
              },
            });
            await prisma.orderStatusHistory.create({
              data: { order_id: existing.id, status: newStatus },
            });
            accUpdated += 1;
          } else {
            const createdRow = await prisma.order.create({
              data: {
                account_id: account.id,
                posting_number: order.posting_number,
                status: newStatus,
                raw_json: JSON.stringify(order),
                customer_name: order.customer?.name || null,
                original_price: price,
                original_currency: currency,
                created_at: Number.isNaN(createdAt.getTime()) ? new Date() : createdAt,
              },
            });
            await prisma.orderStatusHistory.create({
              data: { order_id: createdRow.id, status: newStatus },
            });
            accCreated += 1;
          }
        }));
      }

      console.log(`  [${since.toISOString().slice(0, 10)} .. ${to.toISOString().slice(0, 10)}] fetched=${postings.length} | total created=${accCreated}, updated=${accUpdated}, unchanged=${accSkipped}`);
    }
  }

  const summary = await prisma.order.groupBy({ by: ['status'], _count: true });
  console.log('\n=== FINAL MONGODB ORDER COUNTS ===');
  console.log(JSON.stringify(summary, null, 2));
  await prisma.$disconnect();
}

main().catch(async (err) => {
  console.error('Backfill failed:', err);
  await prisma.$disconnect();
  process.exit(1);
});
