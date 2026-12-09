import { prisma } from '../prisma';
import { dbStatusFor } from './statusMap';
import { withCache, invalidateCachePrefix } from '../cache/upstash';
import { accountNamesById } from '../accountNames';
import { translateBulk } from '../labels/utils/translate';

export const ORDER_PAGE_SIZE = 25;

let ordersCacheVersion = 1;

export function bumpOrdersCache() {
  ordersCacheVersion += 1;
  invalidateCachePrefix('orders:');
  invalidateCachePrefix('dashboard:');
}

export function orderWhere({ status = 'ALL', account = 'all', date = 'all', from = '', to = '', fromTime = '', toTime = '', q = '' } = {}) {
  const where = {};
  if (status && status !== 'ALL') {
    const parts = String(status).split(',').map((s) => s.trim()).filter(Boolean);
    where.status = parts.length > 1 ? { in: parts } : parts[0];
  }
  if (account && account !== 'all') where.account_id = account;
  if (date && date !== 'all') {
    const IST_OFFSET_MS = 330 * 60 * 1000;
    const nowIst = new Date(Date.now() + IST_OFFSET_MS);
    const istStartOfDay = (d) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 0, 0, 0, 0) - IST_OFFSET_MS);
    if (date === 'today') {
      where.created_at = { gte: istStartOfDay(nowIst) };
    } else if (date === 'yesterday') {
      const yestIst = new Date(nowIst.getTime() - 24 * 60 * 60 * 1000);
      const start = istStartOfDay(yestIst);
      const end = new Date(istStartOfDay(nowIst).getTime() - 1);
      where.created_at = { gte: start, lte: end };
    } else if (date === 'week') {
      const weekIst = new Date(nowIst.getTime() - 7 * 24 * 60 * 60 * 1000);
      where.created_at = { gte: istStartOfDay(weekIst) };
    } else if (date === 'custom') {
      const range = {};
      if (from) {
        const tPart = fromTime ? `${fromTime}:00` : '00:00:00';
        const d = new Date(`${from}T${tPart}+05:30`);
        if (!isNaN(d.getTime())) range.gte = d;
      }
      if (to) {
        const tPart = toTime ? `${toTime}:59.999` : '23:59:59.999';
        const d = new Date(`${to}T${tPart}+05:30`);
        if (!isNaN(d.getTime())) range.lte = d;
      }
      if (range.gte || range.lte) {
        where.created_at = range;
      }
    }
  }
  const needle = String(q || '').trim();
  if (needle) {
    where.OR = [
      { posting_number: { contains: needle } },
      { customer_name: { contains: needle } },
    ];
  }
  return where;
}

function accountKey(account) {
  if (!account || account === 'all') return 'all';
  return typeof account === 'string' ? account : JSON.stringify(account);
}

export async function orderStatusCounts(account = 'all') {
  const key = `orders:counts:v${ordersCacheVersion}:${accountKey(account)}`;
  return withCache(key, 45, async () => {
    const baseWhere = account && account !== 'all' ? { account_id: account } : {};
    const grouped = await prisma.order.groupBy({
      by: ['status'],
      where: baseWhere,
      _count: { _all: true },
    });
    const counts = {
      _total: 0,
      AWAITING_PACKAGING: 0,
      AWAITING_DELIVERY: 0,
      IN_TRANSIT: 0,
      DELIVERED: 0,
      CANCELLED: 0,
    };
    for (const row of grouped) {
      const n = Number(row._count?._all ?? row._count ?? 0);
      counts._total += n;
      if (counts[row.status] !== undefined) counts[row.status] = n;
    }
    return counts;
  });
}

export async function listOrdersPage({
  page = 1,
  pageSize = ORDER_PAGE_SIZE,
  status = 'ALL',
  account = 'all',
  date = 'all',
  from = '',
  to = '',
  fromTime = '',
  toTime = '',
  q = '',
} = {}) {
  const size = Math.min(100, Math.max(1, Number(pageSize) || ORDER_PAGE_SIZE));
  const current = Math.max(1, Number(page) || 1);
  const where = orderWhere({ status, account, date, from, to, fromTime, toTime, q });
  const key = `orders:v${ordersCacheVersion}:${status}:${accountKey(account)}:${date}:${from}:${to}:${fromTime}:${toTime}:${String(q).trim().toLowerCase()}:p${current}:s${size}`;

  const load = async () => {
    const filteredCount = await prisma.order.count({ where });
    const pageCount = Math.max(1, Math.ceil(filteredCount / size));
    if (current > pageCount || filteredCount === 0) {
      return {
        orders: [],
        filteredCount,
        page: current,
        pageSize: size,
        pageCount,
        hasMore: false,
      };
    }
    const rows = await prisma.order.findMany({
      where,
      skip: (current - 1) * size,
      take: size,
      include: {
        statusHistory: { orderBy: { changed_at: 'asc' } },
      },
      orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
    });
    const names = await accountNamesById(rows.map((order) => order.account_id));

    // Collect any Russian fields to translate dynamically (parse raw_json once)
    const namesToTranslate = [];
    const hasCyrillic = (str) => typeof str === 'string' && /[а-яА-ЯёЁ]/.test(str);
    const parsedById = new Map();
    rows.forEach((order) => {
      let parsed = {};
      try { parsed = JSON.parse(order.raw_json); } catch { parsed = {}; }
      parsedById.set(order.id, parsed);
      if (hasCyrillic(parsed.customer?.name)) namesToTranslate.push(parsed.customer.name.trim());
      if (hasCyrillic(parsed.customer?.address?.address_tail)) namesToTranslate.push(parsed.customer.address.address_tail.trim());
      if (hasCyrillic(parsed.customer?.address?.city)) namesToTranslate.push(parsed.customer.address.city.trim());
      if (hasCyrillic(parsed.financial_data?.cluster_to)) namesToTranslate.push(parsed.financial_data.cluster_to.trim());
      if (hasCyrillic(parsed.addressee?.name)) namesToTranslate.push(parsed.addressee.name.trim());
      (parsed.products || []).forEach((prod) => {
        if (hasCyrillic(prod.name)) {
          namesToTranslate.push(prod.name.trim());
        }
      });
    });

    const translatedMap = new Map();
    if (namesToTranslate.length > 0) {
      try {
        const uniqueNames = [...new Set(namesToTranslate)];
        const translations = await translateBulk(uniqueNames);
        uniqueNames.forEach((orig, idx) => {
          if (translations[idx]) translatedMap.set(orig, translations[idx]);
        });
      } catch (err) {
        console.warn('[listOrdersPage] Dynamic translation error:', err.message);
      }
    }

    const swap = (val) => {
      const s = String(val || '').trim();
      return (s && translatedMap.get(s)) || val;
    };

    const orders = rows.map((order) => {
      const parsed = parsedById.get(order.id) || {};

      const compactParsed = {
        status: parsed.status,
        in_process_at: parsed.in_process_at,
        shipment_date: parsed.shipment_date,
        tracking_number: parsed.tracking_number,
        tpl_integration_type: parsed.tpl_integration_type,
        customer: parsed.customer ? {
          name: swap(parsed.customer.name),
          phone: parsed.customer.phone,
          address: parsed.customer.address ? {
            city: swap(parsed.customer.address.city),
            country: parsed.customer.address.country,
            address_tail: swap(parsed.customer.address.address_tail),
            pvz_code: parsed.customer.address.pvz_code,
          } : undefined,
        } : undefined,
        addressee: parsed.addressee ? {
          name: swap(parsed.addressee.name),
          phone: parsed.addressee.phone,
        } : undefined,
        analytics_data: parsed.analytics_data ? {
          city: parsed.analytics_data.city,
          delivery_type: parsed.analytics_data.delivery_type,
          delivery_date_begin: parsed.analytics_data.delivery_date_begin,
          delivery_date_end: parsed.analytics_data.delivery_date_end,
          is_legal: parsed.analytics_data.is_legal,
        } : undefined,
        delivery_method: parsed.delivery_method ? {
          name: parsed.delivery_method.name,
          warehouse: parsed.delivery_method.warehouse,
          tpl_provider: parsed.delivery_method.tpl_provider,
        } : undefined,
        financial_data: parsed.financial_data ? {
          cluster_to: swap(parsed.financial_data.cluster_to),
          products: (parsed.financial_data.products || []).map((fp) => ({
            product_id: fp.product_id,
            price: fp.price,
            old_price: fp.old_price,
            customer_price: fp.customer_price,
            total_discount_percent: fp.total_discount_percent,
            currency_code: fp.currency_code,
          })),
        } : undefined,
        products: (parsed.products || []).map((prod) => {
          const origName = String(prod.name || '').trim();
          const trans = translatedMap.get(origName);
          return {
            name: (trans && trans !== prod.name) ? trans : prod.name,
            _russian_name: (trans && trans !== prod.name) ? (prod._russian_name || prod.name) : prod._russian_name,
            offer_id: prod.offer_id,
            sku: prod.sku,
            quantity: prod.quantity,
            price: prod.price,
            primary_image: prod.primary_image,
          };
        }),
      };

      return {
        id: order.id,
        account_id: order.account_id,
        posting_number: order.posting_number,
        status: order.status || dbStatusFor(parsed.status, 'AWAITING_PACKAGING'),
        created_at: order.created_at,
        customer_name: swap(order.customer_name),
        _accountName: names[order.account_id] || null,
        _parsed: compactParsed,
        _history: order.statusHistory,
      };
    });

    return {
      orders,
      filteredCount,
      page: current,
      pageSize: size,
      pageCount,
      hasMore: current * size < filteredCount,
    };
  };

  try {
    return await withCache(key, 45, load);
  } catch {
    return load();
  }
}
