import { prisma } from '../prisma';
import { ozonPost } from '../../ozon-http.js';
import { ozonErrorMessage, sellerHeaders } from '../ozon/sellerClient';
import { dbStatusFor } from './statusMap';
import { bumpOrdersCache } from './listOrders';

const BASE_URL = 'https://api-seller.ozon.ru';
const MAX_RETRIES = 3;
const RETRY_DELAY_MS = 1500;
const inFlightSyncs = new Map();

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function ozonFetchWithRetry(url, body, headers, label) {
  for (let attempt = 0; attempt < MAX_RETRIES; attempt += 1) {
    const res = await ozonPost(url, body, headers, 60_000);
    if (res.status === 429 || (res.status >= 500 && res.status < 600)) {
      const wait = RETRY_DELAY_MS * (2 ** attempt);
      await sleep(wait);
      continue;
    }
    const text = await res.text();
    let data = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      data = { message: String(text || '').slice(0, 300) };
    }
    if (!res.ok) {
      const err = new Error(ozonErrorMessage(data, res.status));
      err.status = res.status;
      err.label = label;
      throw err;
    }
    return data;
  }
  throw new Error(`${label} failed after ${MAX_RETRIES} retries`);
}

async function fetchAccountPostings(account, { since, to, status }) {
  const headers = sellerHeaders(account);
  const postings = [];
  let cursor = '';
  let page = 0;
  const PAGE_SIZE = 100;

  while (true) {
    page += 1;
    const body = {
      dir: 'DESC',
      filter: {
        since: since.toISOString().replace(/\.\d{3}Z$/, 'Z'),
        to: to.toISOString().replace(/\.\d{3}Z$/, 'Z'),
        status: Array.isArray(status) ? status[0] : status,
      },
      limit: PAGE_SIZE,
      with: { barcodes: true, financial_data: true, analytics_data: true },
    };
    if (cursor) body.cursor = cursor;

    const payload = await ozonFetchWithRetry(
      `${BASE_URL}/v4/posting/fbs/list`,
      body,
      headers,
      `Fetch orders (${account.name}, page ${page})`
    );

    const data = payload.result ?? payload;
    const batch = Array.isArray(data.postings) ? data.postings : [];
    const hasNext = Boolean(data.has_next);
    cursor = data.cursor || '';

    for (const row of batch) {
      if (row?.posting_number) postings.push(row);
    }

    if (!hasNext || batch.length === 0) break;
    if (!cursor) break;
    // Safety cap: up to 5,000 postings (50 pages x 100)
    if (page >= 50) break;
  }

  return postings;
}

async function enrichPostings(account, postings) {
  if (!postings.length) return postings;
  const headers = sellerHeaders(account);
  const skusByOffer = {};
  for (const posting of postings) {
    for (const p of posting.products ?? []) {
      if (p.offer_id && p.sku) skusByOffer[p.offer_id] = p.sku;
    }
  }

  const skus = [...new Set(Object.values(skusByOffer).map(Number).filter((n) => !Number.isNaN(n)))];
  const offerIds = Object.keys(skusByOffer);
  const productInfo = {};
  const dimensionsMap = {};

  for (let i = 0; i < skus.length; i += 50) {
    const batch = skus.slice(i, i + 50);
    try {
      const data = await ozonFetchWithRetry(
        `${BASE_URL}/v3/product/info/list`,
        { sku: batch },
        headers,
        'Product info'
      );
      for (const item of data.items || data.result?.items || []) {
        if (!item?.offer_id) continue;
        const image = item.primary_image;
        const urls = Array.isArray(image)
          ? image.filter((val) => typeof val === 'string' && /^https?:\/\//i.test(val))
          : (typeof image === 'string' && /^https?:\/\//i.test(image) ? [image] : []);
        productInfo[item.offer_id] = { product_id: item.id, primary_image: urls };
      }
    } catch (err) {
      console.warn(`[syncOrders] Product info batch warning (${account.name}):`, err.message);
    }
  }

  for (let i = 0; i < offerIds.length; i += 100) {
    const batch = offerIds.slice(i, i + 100);
    try {
      const data = await ozonFetchWithRetry(
        `${BASE_URL}/v4/product/info/attributes`,
        { filter: { offer_id: batch, visibility: 'ALL' }, limit: 100, sort_dir: 'ASC' },
        headers,
        'Product dimensions'
      );
      for (const item of data.result || []) {
        if (!item?.offer_id) continue;
        dimensionsMap[item.offer_id] = {
          height: item.height,
          width: item.width,
          depth: item.depth,
          dimension_unit: item.dimension_unit,
          weight: item.weight,
          weight_unit: item.weight_unit,
        };
      }
    } catch (err) {
      console.warn(`[syncOrders] Dimensions batch warning (${account.name}):`, err.message);
    }
  }

  for (const posting of postings) {
    for (const p of posting.products ?? []) {
      if (!p.offer_id) continue;
      const info = productInfo[p.offer_id] ?? {};
      const dims = dimensionsMap[p.offer_id] ?? {};
      if (info.product_id != null) p.product_id = info.product_id;
      if (info.primary_image?.length) p.primary_image = info.primary_image;
      if (Object.keys(dims).length) p.dimensions = dims;
    }
  }

  return postings;
}

export async function syncOrdersFromOzon(options = {}) {
  const key = JSON.stringify({
    accountId: options.accountId || 'all',
    mode: options.mode === 'historical' ? 'historical' : 'current',
    from: options.from || '',
    to: options.to || '',
    fromTime: options.fromTime || '',
    toTime: options.toTime || '',
  });
  if (inFlightSyncs.has(key)) {
    return inFlightSyncs.get(key);
  }
  const promise = runSyncOrdersFromOzon(options).finally(() => {
    inFlightSyncs.delete(key);
  });
  inFlightSyncs.set(key, promise);
  return promise;
}

async function runSyncOrdersFromOzon({
  accountId = 'all',
  mode = 'current',
  from = '',
  to = '',
  fromTime = '',
  toTime = '',
} = {}) {
  const whereAccount = accountId && accountId !== 'all'
    ? { id: accountId }
    : { active: true };

  const accounts = await prisma.account.findMany({ where: whereAccount });
  const validAccounts = accounts.filter((a) => a.client_id && a.api_key);
  if (!validAccounts.length) {
    return { synced: 0, created: 0, updated: 0, accounts: [], errors: ['No active Ozon accounts configured.'] };
  }

  const IST_OFFSET_MS = 330 * 60 * 1000;
  const nowIst = new Date(Date.now() + IST_OFFSET_MS);
  const istStartOfDay = (d) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 0, 0, 0, 0) - IST_OFFSET_MS);

  const todayStart = istStartOfDay(nowIst);
  const toTimePart = toTime ? `${toTime}:59.999` : '23:59:59.999';
  const fromTimePart = fromTime ? `${fromTime}:00` : '00:00:00';
  const endDate = to
    ? new Date(`${to}T${toTimePart}+05:30`)
    : new Date(Date.now() + 12 * 60 * 60 * 1000);
  const startDate = from
    ? new Date(`${from}T${fromTimePart}+05:30`)
    : (mode === 'historical' ? new Date(todayStart.getTime() - 7 * 24 * 60 * 60 * 1000) : todayStart);

  const safeEnd = Number.isNaN(endDate.getTime()) ? new Date(Date.now() + 12 * 60 * 60 * 1000) : endDate;
  const safeStart = Number.isNaN(startDate.getTime()) ? todayStart : startDate;

  // Normally fetch from Awaiting Packaging; historical orders come from Awaiting Shipping (awaiting_deliver)
  const targetStatus = mode === 'historical' ? 'awaiting_deliver' : 'awaiting_packaging';

  let created = 0;
  let updated = 0;
  let totalSynced = 0;
  const accountResults = [];
  const errors = [];

  for (const account of validAccounts) {
    try {
      const rawPostings = await fetchAccountPostings(account, {
        since: safeStart,
        to: safeEnd,
        status: targetStatus,
      });

      // Deduplicate by posting_number; in historical mode keep awaiting_packaging & awaiting_deliver
      const uniquePostings = new Map();
      for (const o of rawPostings) {
        if (!o?.posting_number) continue;
        if (mode === 'historical' && o.status !== 'awaiting_packaging' && o.status !== 'awaiting_approve' && o.status !== 'awaiting_deliver') {
          continue;
        }
        if (!uniquePostings.has(o.posting_number)) {
          uniquePostings.set(o.posting_number, o);
        }
      }
      const postingsToProcess = [...uniquePostings.values()];

      // Check which postings already exist in DB so we only enrich new or incomplete ones
      const existingRows = await prisma.order.findMany({
        where: {
          account_id: account.id,
          posting_number: { in: postingsToProcess.map((o) => o.posting_number) },
        },
      });
      const existingByPosting = new Map(existingRows.map((r) => [r.posting_number, r]));

      const needEnrich = postingsToProcess.filter((o) => {
        const ex = existingByPosting.get(o.posting_number);
        if (!ex) return true;
        try {
          const parsed = JSON.parse(ex.raw_json || '{}');
          return !parsed.products?.[0]?.primary_image;
        } catch {
          return true;
        }
      });

      if (needEnrich.length > 0) {
        await enrichPostings(account, needEnrich);
      }

      const UPSERT_BATCH = 10;
      for (let idx = 0; idx < postingsToProcess.length; idx += UPSERT_BATCH) {
        const chunk = postingsToProcess.slice(idx, idx + UPSERT_BATCH);
        await Promise.all(chunk.map(async (order) => {
          const newStatus = dbStatusFor(order.status, 'AWAITING_PACKAGING');
          const pr = order.products?.[0] || {};
          const fp = order.financial_data?.products?.find(
            (x) => x.product_id == pr.offer_id || x.product_id == pr.product_id || x.product_id == pr.sku
          ) || order.financial_data?.products?.[0] || {};
          const price = parseFloat(fp.price || pr.price || 0) || 0;
          const currency = fp.currency_code || 'USD';
          const orderCreatedAt = order.in_process_at ? new Date(order.in_process_at) : new Date();

          const existing = existingByPosting.get(order.posting_number);

          if (existing) {
            const statusChanged = existing.status !== newStatus;
            if (!statusChanged && !needEnrich.includes(order)) {
              totalSynced += 1;
              return;
            }
            let prevParsed = {};
            try { prevParsed = JSON.parse(existing.raw_json || '{}'); } catch { prevParsed = {}; }
            if (Array.isArray(prevParsed.products) && Array.isArray(order.products)) {
              order.products.forEach((p, i) => {
                const prevProd = prevParsed.products[i];
                if (prevProd && prevProd._russian_name && prevProd._russian_name === p.name) {
                  p._russian_name = prevProd._russian_name;
                  p.name = prevProd.name;
                }
                if (!p.primary_image && prevProd?.primary_image) {
                  p.primary_image = prevProd.primary_image;
                }
                if (!p.dimensions && prevProd?.dimensions) {
                  p.dimensions = prevProd.dimensions;
                }
              });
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
            if (statusChanged) {
              await prisma.orderStatusHistory.create({
                data: { order_id: existing.id, status: newStatus },
              });
            }
            updated += 1;
          } else {
            const safeCreatedAt = Number.isNaN(orderCreatedAt.getTime()) ? new Date() : orderCreatedAt;
            try {
              const createdRow = await prisma.order.create({
                data: {
                  account_id: account.id,
                  posting_number: order.posting_number,
                  status: newStatus,
                  raw_json: JSON.stringify(order),
                  customer_name: order.customer?.name || null,
                  original_price: price,
                  original_currency: currency,
                  created_at: safeCreatedAt,
                },
              });
              await prisma.orderStatusHistory.create({
                data: { order_id: createdRow.id, status: newStatus },
              });
              created += 1;
            } catch (createErr) {
              if (createErr?.code !== 'P2002') throw createErr;
              await prisma.order.update({
                where: { account_id_posting_number: { account_id: account.id, posting_number: order.posting_number } },
                data: {
                  status: newStatus,
                  raw_json: JSON.stringify(order),
                  customer_name: order.customer?.name || null,
                  original_price: price,
                  original_currency: currency,
                },
              });
              updated += 1;
            }
          }
          totalSynced += 1;
        }));
      }

      accountResults.push({ id: account.id, name: account.name, count: postingsToProcess.length, status: targetStatus });
    } catch (err) {
      errors.push(`${account.name}: ${err.message}`);
    }
  }

  bumpOrdersCache();

  return {
    synced: totalSynced,
    created,
    updated,
    mode,
    ozonStatus: targetStatus,
    accounts: accountResults,
    errors,
    syncedAt: new Date().toISOString(),
  };
}
