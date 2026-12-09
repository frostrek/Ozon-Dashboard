import { prisma } from '../prisma';
import { withCache, invalidateCachePrefix } from '../cache/upstash';
import { translateBulk } from '../labels/utils/translate';

export const PRODUCT_PAGE_SIZE = 25;

let productsCacheVersion = 2;

export function bumpProductsCache() {
  productsCacheVersion += 1;
  invalidateCachePrefix('products:');
}
const PRODUCT_SELECT = {
  id: true,
  account_id: true,
  ozon_id: true,
  sku: true,
  name: true,
  brand: true,
  price: true,
  old_price: true,
  currency: true,
  stock: true,
  reserved_stock: true,
  fbo_stock: true,
  rating: true,
  content_rating: true,
  status: true,
  status_name: true,
  variant_group_id: true,
  ozon_created_at: true,
  created_at: true,
  updated_at: true,
  images_json: true,
  attributes_json: true,
};

export const PRODUCT_STATUS_MAP = {
  'Продается': 'For sale',
  'Продаётся': 'For sale',
  'Не продается': 'Not for sale',
  'Не продаётся': 'Not for sale',
  'Готов к продаже': 'Ready for sale',
  'Не готов к продаже': 'Not ready for sale',
  'На модерации': 'Under moderation',
  'Ошибка': 'Error',
  'Ошибка валидации': 'Validation error',
  'Отклонен': 'Rejected',
  'Отклонён': 'Rejected',
  'В архиве': 'Archived',
  'Архив': 'Archived',
  'Заблокирован': 'Blocked',
  'Черновик': 'Draft',
  'Создан': 'Created',
  'Снят с продажи': 'Delisted',
  'Импортирован': 'Imported',
};

export function translateProductStatus(statusName) {
  if (!statusName) return statusName;
  const trimmed = String(statusName).trim();
  if (PRODUCT_STATUS_MAP[trimmed]) return PRODUCT_STATUS_MAP[trimmed];
  const normalized = trimmed.toLowerCase().replace(/ё/g, 'е');
  for (const [ru, en] of Object.entries(PRODUCT_STATUS_MAP)) {
    if (normalized === ru.toLowerCase().replace(/ё/g, 'е')) return en;
  }
  return trimmed;
}

function appendAnd(where, clause) {
  where.AND = [...(where.AND || []), clause];
}

export function productWhere({ tab = 'ALL', account = 'all', list = 'all', q = '' } = {}) {
  const where = {};
  if (account && account !== 'all') where.account_id = account;

  if (tab === 'READY_FOR_SALE') {
    where.status = 'ACTIVE';
    where.stock = { gt: 0 };
  } else if (tab === 'ERROR') {
    where.status = 'ERROR';
  } else if (tab === 'FOR_IMPROVEMENT') {
    where.content_rating = { lt: 50 };
  } else if (tab === 'INACTIVE') {
    where.status = 'ACTIVE';
    where.stock = 0;
  } else if (tab === 'ARCHIVE') {
    where.status = 'ARCHIVED';
  } else if (tab === 'LOW_STOCK') {
    where.status = { not: 'ARCHIVED' };
    where.stock = { lt: 5 };
  } else if (tab === 'OUT_OF_STOCK') {
    where.status = { not: 'ARCHIVED' };
    where.stock = 0;
  }

  if (list === 'listed') {
    appendAnd(where, { status: { not: 'ARCHIVED' } });
  } else if (list === 'selling') {
    appendAnd(where, {
      OR: [
        { status: 'ACTIVE' },
        { status_name: 'Продается' },
        { status_name: 'Продаётся' },
        { status_name: 'For sale' },
      ],
    });
  } else if (list === 'out') {
    where.status = { not: 'ARCHIVED' };
    where.stock = 0;
  } else if (list === 'error') {
    where.status = 'ERROR';
  }

  const needle = String(q || '').trim();
  if (needle) {
    const search = [
      { name: { contains: needle, mode: 'insensitive' } },
      { sku: { contains: needle, mode: 'insensitive' } },
      { ozon_id: { contains: needle, mode: 'insensitive' } },
      { brand: { contains: needle, mode: 'insensitive' } },
    ];
    where.AND = [...(where.AND || []), { OR: search }];
  }
  return where;
}

function iso(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function num(value, fallback = null) {
  if (value == null) return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function jsonText(value) {
  if (value == null) return null;
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value);
  } catch {
    return null;
  }
}

async function accountNamesById(ids) {
  const unique = [...new Set((ids || []).map((id) => String(id || '')).filter(Boolean))];
  if (!unique.length) return {};
  const rows = await prisma.account.findMany({
    where: { id: { in: unique } },
    select: { id: true, name: true },
  });
  return Object.fromEntries(rows.map((row) => [row.id, row.name || 'Untitled account']));
}

function serialize(product, names = {}, translatedMap = new Map()) {
  const accountId = String(product.account_id || '');
  const translatedName = translatedMap.get(product.name) || product.name;
  return {
    id: String(product.id || ''),
    account_id: accountId,
    ozon_id: product.ozon_id == null ? '' : String(product.ozon_id),
    sku: product.sku == null ? '' : String(product.sku),
    name: translatedName == null ? '' : String(translatedName),
    brand: product.brand == null ? null : String(product.brand),
    price: num(product.price, 0),
    old_price: num(product.old_price),
    currency: product.currency == null ? 'USD' : String(product.currency),
    stock: num(product.stock, 0) ?? 0,
    reserved_stock: num(product.reserved_stock, 0) ?? 0,
    fbo_stock: num(product.fbo_stock, 0) ?? 0,
    rating: num(product.rating),
    content_rating: num(product.content_rating),
    status: product.status == null ? '' : String(product.status),
    status_name: product.status_name == null ? null : (translatedMap.get(product.status_name) || translateProductStatus(product.status_name)),
    variant_group_id: product.variant_group_id == null ? null : String(product.variant_group_id),
    ozon_created_at: iso(product.ozon_created_at),
    created_at: iso(product.created_at),
    updated_at: iso(product.updated_at),
    images_json: jsonText(product.images_json),
    attributes_json: jsonText(product.attributes_json),
    account_name: names[accountId] || product.account_name || null,
  };
}

export async function listProductsPage({
  page = 1,
  pageSize = PRODUCT_PAGE_SIZE,
  tab = 'ALL',
  account = 'all',
  list = 'all',
  q = '',
} = {}) {
  const size = Math.min(100, Math.max(1, Number(pageSize) || PRODUCT_PAGE_SIZE));
  const current = Math.max(1, Number(page) || 1);
  const where = productWhere({ tab, account, list, q });
  const accountKey = typeof account === 'string' ? account : JSON.stringify(account);
  const key = `products:v${productsCacheVersion}:${tab}:${accountKey}:${list}:${q.trim().toLowerCase()}:p${current}:s${size}`;
  const orderBy = [{ ozon_created_at: 'desc' }];

  const load = async () => {
    const total = await prisma.product.count({ where });
    const pageCount = Math.max(1, Math.ceil(total / size));
    if (current > pageCount || total === 0) {
      return {
        products: [],
        total,
        page: current,
        pageSize: size,
        pageCount,
        hasMore: false,
      };
    }
    const rows = await prisma.product.findMany({
      where,
      orderBy,
      skip: (current - 1) * size,
      take: size,
      select: PRODUCT_SELECT,
    });
    const names = await accountNamesById(rows.map((row) => row.account_id));

    // Translate Cyrillic names and any unmapped Cyrillic status_name in batch
    const cyrillicTexts = [
      ...new Set([
        ...rows.map((r) => r.name).filter((name) => name && /[а-яА-ЯёЁ]/.test(name)),
        ...rows
          .map((r) => r.status_name)
          .filter((s) => s && /[а-яА-ЯёЁ]/.test(translateProductStatus(s))),
      ]),
    ];

    const translatedMap = new Map();
    if (cyrillicTexts.length > 0) {
      try {
        const translated = await translateBulk(cyrillicTexts);
        cyrillicTexts.forEach((orig, idx) => {
          translatedMap.set(orig, translated[idx] || orig);
        });
      } catch (err) {
        console.error('[listProducts] Translation error:', err);
      }
    }

    const products = rows.map((row) => serialize(row, names, translatedMap)).sort((a, b) => {
      const aTime = new Date(a.ozon_created_at || a.created_at || 0).getTime();
      const bTime = new Date(b.ozon_created_at || b.created_at || 0).getTime();
      return (Number.isFinite(bTime) ? bTime : 0) - (Number.isFinite(aTime) ? aTime : 0);
    });
    return {
      products,
      total,
      page: current,
      pageSize: size,
      pageCount,
      hasMore: current * size < total,
    };
  };

  try {
    return await withCache(key, 60, load);
  } catch {
    return load();
  }
}

export async function productTabCounts(account = 'all') {
  const accountKey = typeof account === 'string' ? account : JSON.stringify(account);
  const key = `products:counts:v${productsCacheVersion}:${accountKey}`;
  const load = async () => {
    const tabs = ['ALL', 'READY_FOR_SALE', 'ERROR', 'FOR_IMPROVEMENT', 'INACTIVE', 'ARCHIVE', 'LOW_STOCK', 'OUT_OF_STOCK'];
    const entries = await Promise.all(tabs.map(async (tab) => {
      const total = await prisma.product.count({ where: productWhere({ tab, account }) });
      return [tab, Number(total) || 0];
    }));
    return Object.fromEntries(entries);
  };
  try {
    return await withCache(key, 300, load);
  } catch {
    return load();
  }
}
