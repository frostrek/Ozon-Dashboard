import nodemailer from 'nodemailer';
import ExcelJS from 'exceljs';
import { PDFDocument } from 'pdf-lib';
import { prisma } from '../prisma';
import { getMongoDb } from '../mongo';
import { accountNamesById } from '../accountNames';
import { orderWhere } from './listOrders';
import { syncOrdersFromOzon } from './syncOrders';
import { buildShipmentWorkbook, fetchUsdToInrRate } from './shipmentExcel';
import { renderProductListPdf } from '../ozon/fbsDocuments';
import { translateBulk } from '../labels/utils/translate';
import { renderThermalLabelsForOrders } from '../labels/thermalOrderService';
import { renderOrdersToPdf } from '../../03-generate.js';

const SETTINGS_COL = 'app_dispatch_settings';
const LOGS_COL = 'app_dispatch_logs';
const SETTINGS_ID = 'morning_dispatch';
const IST_OFFSET_MS = 330 * 60 * 1000;

const hasRussian = (str) => typeof str === 'string' && /[а-яА-ЯёЁ]/.test(str);

function maskSecret(value) {
  if (!value) return '';
  const text = String(value);
  return text.length <= 4 ? '••••' : `••••${text.slice(-4)}`;
}

function normalizeEmails(value) {
  if (!value) return [];
  return [...new Set(
    String(value)
      .split(/[\s,;]+/)
      .map((s) => s.trim().toLowerCase())
      .filter((s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s))
  )];
}

function normalizeTime(value, fallback) {
  const s = String(value || '').trim();
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(s) ? s : fallback;
}

export function istDispatchWindow(settings = {}, now = new Date()) {
  const istNow = new Date(now.getTime() + IST_OFFSET_MS);
  const today = istNow.toISOString().slice(0, 10);
  const istYest = new Date(istNow.getTime() - 24 * 60 * 60 * 1000);
  const yesterday = istYest.toISOString().slice(0, 10);
  return {
    dateKey: today,
    from: yesterday,
    to: today,
    fromTime: normalizeTime(settings.window_from_time, '10:30'),
    toTime: normalizeTime(settings.window_to_time, '10:30'),
  };
}

export async function getDispatchSettings() {
  const db = await getMongoDb();
  const doc = await db.collection(SETTINGS_COL).findOne({ _id: SETTINGS_ID });
  return {
    enabled: Boolean(doc?.enabled),
    gmail_user: String(doc?.gmail_user || process.env.DISPATCH_GMAIL_USER || '').trim(),
    gmail_app_password: String(doc?.gmail_app_password || process.env.DISPATCH_GMAIL_APP_PASSWORD || '').trim(),
    recipients: Array.isArray(doc?.recipients) ? doc.recipients : normalizeEmails(process.env.DISPATCH_RECIPIENTS || ''),
    send_time: normalizeTime(doc?.send_time, '10:35'),
    window_from_time: normalizeTime(doc?.window_from_time, '10:30'),
    window_to_time: normalizeTime(doc?.window_to_time, '10:30'),
    updated_at: doc?.updated_at || null,
  };
}

export function publicDispatchSettings(row) {
  return {
    enabled: Boolean(row.enabled),
    gmail_user: row.gmail_user || '',
    gmail_app_password_set: Boolean(row.gmail_app_password),
    gmail_app_password_masked: maskSecret(row.gmail_app_password),
    recipients: (row.recipients || []).join(', '),
    send_time: normalizeTime(row.send_time, '10:35'),
    window_from_time: normalizeTime(row.window_from_time, '10:30'),
    window_to_time: normalizeTime(row.window_to_time, '10:30'),
    updated_at: row.updated_at || null,
  };
}

export async function saveDispatchSettings(input = {}) {
  const current = await getDispatchSettings();
  const gmailUser = input.gmail_user !== undefined ? String(input.gmail_user || '').trim() : current.gmail_user;
  const rawPass = input.gmail_app_password !== undefined ? String(input.gmail_app_password || '').trim() : '';
  const gmailAppPassword = (!rawPass || rawPass.startsWith('••••'))
    ? current.gmail_app_password
    : rawPass.replace(/\s+/g, '');
  const recipients = input.recipients !== undefined ? normalizeEmails(input.recipients) : current.recipients;
  const enabled = input.enabled !== undefined ? Boolean(input.enabled) : current.enabled;
  const send_time = input.send_time !== undefined ? normalizeTime(input.send_time, '') : current.send_time;
  const window_from_time = input.window_from_time !== undefined ? normalizeTime(input.window_from_time, '') : current.window_from_time;
  const window_to_time = input.window_to_time !== undefined ? normalizeTime(input.window_to_time, '') : current.window_to_time;

  if (!send_time || !window_from_time || !window_to_time) {
    const err = new Error('Enter valid 24-hour times (HH:MM) for Send Time and Order Window.');
    err.status = 400;
    throw err;
  }

  if (enabled || gmailUser || recipients.length) {
    if (gmailUser && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(gmailUser)) {
      const err = new Error('Enter a valid Gmail address.');
      err.status = 400;
      throw err;
    }
    if (enabled && (!gmailUser || !gmailAppPassword || !recipients.length)) {
      const err = new Error('Gmail address, Gmail App Password, and at least one recipient email are required to enable daily dispatch.');
      err.status = 400;
      throw err;
    }
  }

  const next = {
    enabled,
    gmail_user: gmailUser,
    gmail_app_password: gmailAppPassword,
    recipients,
    send_time,
    window_from_time,
    window_to_time,
    updated_at: new Date().toISOString(),
  };

  const db = await getMongoDb();
  await db.collection(SETTINGS_COL).updateOne(
    { _id: SETTINGS_ID },
    { $set: next },
    { upsert: true }
  );
  return next;
}

export async function listDispatchLogs(limit = 10) {
  const db = await getMongoDb();
  const rows = await db.collection(LOGS_COL)
    .find({})
    .sort({ createdAt: -1 })
    .limit(limit)
    .toArray();
  return rows.map((r) => ({
    id: String(r._id),
    dateKey: r.dateKey,
    trigger: r.trigger || 'manual',
    status: r.status,
    orderCount: r.orderCount || 0,
    perAccount: r.perAccount || {},
    verified: r.verified || null,
    syncErrors: r.syncErrors || [],
    error: r.error || '',
    messageId: r.messageId || '',
    createdAt: r.createdAt,
  }));
}

async function translateOrdersForDispatch(orders) {
  const texts = new Set();
  for (const order of orders) {
    if (hasRussian(order?.customer?.name)) texts.add(order.customer.name.trim());
    if (hasRussian(order?.customer?.address?.address_tail)) texts.add(order.customer.address.address_tail.trim());
    if (hasRussian(order?.customer?.address?.city)) texts.add(order.customer.address.city.trim());
    if (hasRussian(order?.financial_data?.cluster_to)) texts.add(order.financial_data.cluster_to.trim());
    if (hasRussian(order?.addressee?.name)) texts.add(order.addressee.name.trim());
    if (hasRussian(order?.delivery_method?.warehouse)) texts.add(order.delivery_method.warehouse.trim());
    if (hasRussian(order?.delivery_method?.tpl_provider)) texts.add(order.delivery_method.tpl_provider.trim());
    if (hasRussian(order?.delivery_method?.name)) texts.add(order.delivery_method.name.trim());
    for (const p of order?.products || []) {
      if (hasRussian(p?.name)) texts.add(p.name.trim());
    }
  }
  if (!texts.size) return orders;

  const unique = [...texts];
  const map = new Map();
  try {
    const out = await translateBulk(unique);
    unique.forEach((orig, i) => {
      if (out[i]) map.set(orig, out[i]);
    });
  } catch (err) {
    console.warn('[morningDispatch] Translation warning:', err.message);
    return orders;
  }

  const swap = (v) => {
    const s = String(v || '').trim();
    return (s && map.get(s)) || v;
  };

  return orders.map((order) => ({
    ...order,
    customer: order.customer
      ? {
          ...order.customer,
          name: swap(order.customer.name),
          address: order.customer.address
            ? {
                ...order.customer.address,
                address_tail: swap(order.customer.address.address_tail),
                city: swap(order.customer.address.city),
              }
            : order.customer.address,
        }
      : order.customer,
    addressee: order.addressee ? { ...order.addressee, name: swap(order.addressee.name) } : order.addressee,
    financial_data: order.financial_data
      ? { ...order.financial_data, cluster_to: swap(order.financial_data.cluster_to) }
      : order.financial_data,
    delivery_method: order.delivery_method
      ? {
          ...order.delivery_method,
          warehouse: swap(order.delivery_method.warehouse),
          tpl_provider: swap(order.delivery_method.tpl_provider),
          name: swap(order.delivery_method.name),
        }
      : order.delivery_method,
    products: Array.isArray(order.products)
      ? order.products.map((p) => ({ ...p, name: swap(p.name) }))
      : order.products,
  }));
}

function firstHttpUrl(value) {
  if (!value) return '';
  if (typeof value === 'string') {
    const t = value.trim();
    return /^https?:\/\//i.test(t) || t.startsWith('data:image/') ? t : '';
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      const u = firstHttpUrl(item);
      if (u) return u;
    }
    return '';
  }
  if (typeof value === 'object') return firstHttpUrl(value.url || value.src || value.href || value.file_name);
  return '';
}

async function verifyExcelBuffer(buffer, expectedOrders) {
  if (!buffer || buffer.length < 100 || buffer[0] !== 0x50 || buffer[1] !== 0x4b) {
    throw new Error('Generated Excel file failed integrity check.');
  }
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const sheet = wb.worksheets[0];
  const dataRows = Math.max(0, (sheet?.rowCount || 0) - 1);
  if (dataRows !== expectedOrders) {
    throw new Error(`Excel row mismatch: expected ${expectedOrders} rows, got ${dataRows}.`);
  }
  return { bytes: buffer.length, rows: dataRows };
}

async function verifyPdfBuffer(buffer, label, minPages = 1) {
  if (!buffer || buffer.length < 100 || buffer.subarray(0, 5).toString('utf8') !== '%PDF-') {
    throw new Error(`${label} failed PDF header integrity check.`);
  }
  const doc = await PDFDocument.load(buffer);
  const pages = doc.getPageCount();
  if (pages < minPages) {
    throw new Error(`${label} page count check failed (expected >= ${minPages}, got ${pages}).`);
  }
  return { bytes: buffer.length, pages };
}

async function sendGmailWithRetry({ user, pass, to, subject, html, attachments }) {
  const transporter = nodemailer.createTransport({
    host: 'smtp.gmail.com',
    port: 465,
    secure: true,
    auth: { user, pass },
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 45_000,
  });

  let lastErr;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      return await transporter.sendMail({
        from: `"Ozon Dashboard" <${user}>`,
        to: to.join(', '),
        subject,
        html,
        attachments,
      });
    } catch (err) {
      lastErr = err;
      if (attempt < 3) await new Promise((r) => setTimeout(r, attempt * 2500));
    }
  }
  throw lastErr;
}

function safeSlug(name) {
  return String(name || 'account')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'account';
}

let dispatchInFlight = false;

export function startMorningDispatchScheduler() {
  if (globalThis.__ozonDispatchSchedulerStarted) return;
  globalThis.__ozonDispatchSchedulerStarted = true;

  const checkAndRun = async () => {
    if (dispatchInFlight) return;
    try {
      const settings = await getDispatchSettings();
      if (!settings.enabled || !settings.gmail_user || !settings.gmail_app_password || !settings.recipients.length) {
        return;
      }

      const [targetHour, targetMinute] = normalizeTime(settings.send_time, '10:35').split(':').map(Number);
      const istNow = new Date(Date.now() + IST_OFFSET_MS);
      const hour = istNow.getUTCHours();
      const minute = istNow.getUTCMinutes();
      if (hour < targetHour || (hour === targetHour && minute < targetMinute)) return;

      const win = istDispatchWindow(settings);
      const db = await getMongoDb();
      const alreadySent = await db.collection(LOGS_COL).findOne({ dateKey: win.dateKey, status: 'sent' });
      if (alreadySent) return;

      dispatchInFlight = true;
      await runMorningDispatch({ force: false, trigger: 'auto' });
    } catch (err) {
      console.error('[morningDispatch] Auto-scheduler error:', err.message);
    } finally {
      dispatchInFlight = false;
    }
  };

  setTimeout(checkAndRun, 15_000);
  setInterval(checkAndRun, 60_000);
}

export async function runMorningDispatch({ force = false, trigger = 'manual' } = {}) {
  const settings = await getDispatchSettings();
  if (!settings.gmail_user || !settings.gmail_app_password || !settings.recipients.length) {
    throw new Error('Configure Gmail address, Gmail App Password, and recipients first.');
  }
  if (trigger === 'cron' && !settings.enabled && !force) {
    return { skipped: true, reason: 'Morning dispatch is disabled in Settings.' };
  }

  const win = istDispatchWindow(settings);
  const db = await getMongoDb();

  if (!force) {
    const existing = await db.collection(LOGS_COL).findOne({ dateKey: win.dateKey, status: 'sent' });
    if (existing) {
      return { skipped: true, reason: `Dispatch already sent for ${win.dateKey}.` };
    }
  }

  const activeAccounts = await prisma.account.findMany({
    where: { active: true },
    select: { id: true, name: true, client_id: true, api_key: true },
    orderBy: { name: 'asc' },
  });

  const syncErrors = [];
  try {
    const [histRes, curRes] = await Promise.all([
      syncOrdersFromOzon({
        accountId: 'all',
        mode: 'historical',
        from: win.from,
        to: win.to,
        fromTime: win.fromTime,
        toTime: win.toTime,
      }),
      syncOrdersFromOzon({ accountId: 'all', mode: 'current' }),
    ]);
    if (Array.isArray(histRes?.errors)) syncErrors.push(...histRes.errors);
    if (Array.isArray(curRes?.errors)) syncErrors.push(...curRes.errors);
  } catch (err) {
    syncErrors.push(err.message || 'Ozon sync warning');
  }

  const uniqueSyncErrors = [...new Set(syncErrors.filter(Boolean))];

  const where = orderWhere({
    status: 'AWAITING_PACKAGING,AWAITING_DELIVERY',
    account: 'all',
    date: 'custom',
    from: win.from,
    to: win.to,
    fromTime: win.fromTime,
    toTime: win.toTime,
  });

  const rows = await prisma.order.findMany({
    where,
    select: {
      id: true,
      account_id: true,
      posting_number: true,
      status: true,
      created_at: true,
      raw_json: true,
    },
    orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
  });

  const accountNames = await accountNamesById(rows.map((r) => r.account_id));
  const perAccount = {};
  const accountById = new Map(activeAccounts.map((acc) => [acc.id, acc]));
  const byAccount = new Map(
    activeAccounts.map((acc) => [
      acc.id,
      { id: acc.id, name: acc.name, account: acc, orders: [], shippingOrders: [], productLines: [], packaging: 0, shipping: 0 },
    ])
  );

  let packagingCount = 0;
  let shippingCount = 0;

  for (const row of rows) {
    const acctName = accountNames[row.account_id] || 'Unknown';
    if (!byAccount.has(row.account_id)) {
      byAccount.set(row.account_id, {
        id: row.account_id,
        name: acctName,
        account: accountById.get(row.account_id) || null,
        orders: [],
        shippingOrders: [],
        productLines: [],
        packaging: 0,
        shipping: 0,
      });
    }
    const bucket = byAccount.get(row.account_id);

    perAccount[acctName] = (perAccount[acctName] || 0) + 1;
    let parsed = {};
    try { parsed = row.raw_json ? JSON.parse(row.raw_json) : {}; } catch {}
    const orderObj = {
      ...row,
      account: bucket.account,
      parsed,
      ...parsed,
      posting_number: row.posting_number || parsed.posting_number,
    };

    if (row.status === 'AWAITING_PACKAGING') {
      packagingCount += 1;
      bucket.packaging += 1;
    } else if (row.status === 'AWAITING_DELIVERY') {
      shippingCount += 1;
      bucket.shipping += 1;
      if (bucket.account) bucket.shippingOrders.push(orderObj);
    }

    bucket.orders.push(orderObj);

    const warehouse = parsed.delivery_method?.warehouse || '';
    const deliveryService = parsed.delivery_method?.tpl_provider || parsed.delivery_method?.name || '';
    for (const p of Array.isArray(parsed.products) ? parsed.products : []) {
      bucket.productLines.push({
        orderId: row.id,
        postingNumber: row.posting_number || parsed.posting_number || '',
        warehouse,
        deliveryService,
        name: p.name || p.title || 'Product',
        sku: String(p.offer_id || p.sku || '').trim(),
        quantity: Number(p.quantity) || 1,
        image: firstHttpUrl(p.primary_image || p.photo || p.image || p.images || p.picture),
      });
    }
  }

  const verifiedByAccount = {};
  const accountBundles = [];
  let totalOrders = 0;

  try {
    const rate = rows.length > 0 ? await fetchUsdToInrRate() : 84;

    for (const bucket of byAccount.values()) {
      totalOrders += bucket.orders.length;
      if (bucket.orders.length === 0) {
        verifiedByAccount[bucket.name] = { orders: 0, excel: null, productList: null, manifest: null };
        continue;
      }

      const translatedOrders = await translateOrdersForDispatch(bucket.orders);
      const [excelBuf, productListBuf, manifestBuf] = await Promise.all([
        buildShipmentWorkbook(translatedOrders, rate),
        renderProductListPdf(bucket.productLines, {
          date: new Date(),
          shipmentCount: bucket.orders.length,
        }),
        renderOrdersToPdf(translatedOrders),
      ]);

      const excelCheck = await verifyExcelBuffer(excelBuf, bucket.orders.length);
      const productListCheck = await verifyPdfBuffer(productListBuf, `${bucket.name} Product List PDF`, 1);
      const manifestCheck = await verifyPdfBuffer(manifestBuf, `${bucket.name} Manifest PDF`, bucket.orders.length);

      let thermalBuf = null;
      let thermalCheck = null;
      if (bucket.shippingOrders.length > 0) {
        try {
          thermalBuf = await renderThermalLabelsForOrders(bucket.shippingOrders);
          thermalCheck = await verifyPdfBuffer(thermalBuf, `${bucket.name} Thermal Labels PDF`, 1);
        } catch (labelErr) {
          syncErrors.push(`${bucket.name} Thermal Labels: ${labelErr.message}`);
        }
      }

      verifiedByAccount[bucket.name] = {
        orders: bucket.orders.length,
        excel: excelCheck,
        productList: productListCheck,
        manifest: manifestCheck,
        thermal: thermalCheck,
      };

      const slug = safeSlug(bucket.name);
      const files = [
        { filename: `${slug}-orders-${win.dateKey}.xlsx`, content: excelBuf },
        { filename: `${slug}-product-list-${win.dateKey}.pdf`, content: productListBuf },
        { filename: `${slug}-manifest-${win.dateKey}.pdf`, content: manifestBuf },
      ];
      if (thermalBuf) {
        files.push({ filename: `${slug}-thermal-labels-${win.dateKey}.pdf`, content: thermalBuf });
      }
      accountBundles.push({
        accountName: bucket.name,
        orders: bucket.orders.length,
        packaging: bucket.packaging,
        shipping: bucket.shipping,
        checks: verifiedByAccount[bucket.name],
        attachments: files,
      });
    }

    const allAttachments = accountBundles.flatMap((b) => b.attachments);
    const totalBytes = allAttachments.reduce((sum, a) => sum + (a.content?.length || 0), 0);
    const MAX_SINGLE_EMAIL_BYTES = 20 * 1024 * 1024; // stay safely under Gmail 25 MB limit

    const warningHtml = uniqueSyncErrors.length
      ? `<div style="background:#FEF2F2;border:1px solid #FECACA;color:#991B1B;padding:10px 14px;border-radius:8px;margin-bottom:14px;"><strong>Sync Warning:</strong> ${uniqueSyncErrors.join(' | ')}</div>`
      : '';

    const subjectPrefix = uniqueSyncErrors.length ? '[Sync Warning] ' : '';
    const messageIds = [];

    if (totalBytes <= MAX_SINGLE_EMAIL_BYTES) {
      const accountRowsHtml = [...byAccount.values()]
        .map((b) => {
          const v = verifiedByAccount[b.name];
          const verifyCell = b.orders.length > 0 && v?.excel
            ? `Excel ${v.excel.rows}r &middot; Manifest ${v.manifest.pages}p &middot; List ${v.productList.pages}p${v.thermal ? ` &middot; Labels ${v.thermal.pages}p` : ''}`
            : 'No orders (no files)';
          return `<tr>
            <td style="padding:7px 12px;border:1px solid #E2E8F0;font-weight:600;">${b.name}</td>
            <td style="padding:7px 12px;border:1px solid #E2E8F0;text-align:right;">${b.packaging}</td>
            <td style="padding:7px 12px;border:1px solid #E2E8F0;text-align:right;">${b.shipping}</td>
            <td style="padding:7px 12px;border:1px solid #E2E8F0;text-align:right;font-weight:700;">${b.orders.length}</td>
            <td style="padding:7px 12px;border:1px solid #E2E8F0;font-size:12px;color:#065F46;">${verifyCell}</td>
          </tr>`;
        })
        .join('');

      const html = `
        <div style="font-family:Segoe UI,Arial,sans-serif;max-width:720px;color:#0F172A;line-height:1.5;">
          <h2 style="margin:0 0 6px;color:#0C5D58;">Ozon Morning Packing Dispatch — ${win.dateKey}</h2>
          <p style="margin:0 0 14px;color:#475569;font-size:13px;">Window: <strong>${win.from} ${win.fromTime}</strong> &rarr; <strong>${win.to} ${win.toTime} IST</strong> (Separate files attached per active account)</p>
          ${warningHtml}
          <table style="border-collapse:collapse;width:100%;margin:14px 0;font-size:13.5px;">
            <thead>
              <tr style="background:#F8FAFC;">
                <th style="padding:7px 12px;border:1px solid #E2E8F0;text-align:left;">Account</th>
                <th style="padding:7px 12px;border:1px solid #E2E8F0;text-align:right;">Packaging</th>
                <th style="padding:7px 12px;border:1px solid #E2E8F0;text-align:right;">Shipping</th>
                <th style="padding:7px 12px;border:1px solid #E2E8F0;text-align:right;">Total</th>
                <th style="padding:7px 12px;border:1px solid #E2E8F0;text-align:left;">Verified Files</th>
              </tr>
            </thead>
            <tbody>
              ${accountRowsHtml}
              <tr style="background:#F0FDFA;font-weight:700;">
                <td style="padding:7px 12px;border:1px solid #E2E8F0;">All Active Accounts</td>
                <td style="padding:7px 12px;border:1px solid #E2E8F0;text-align:right;">${packagingCount}</td>
                <td style="padding:7px 12px;border:1px solid #E2E8F0;text-align:right;">${shippingCount}</td>
                <td style="padding:7px 12px;border:1px solid #E2E8F0;text-align:right;">${totalOrders}</td>
                <td style="padding:7px 12px;border:1px solid #E2E8F0;font-size:12px;color:#065F46;">${allAttachments.length} verified attachment(s)</td>
              </tr>
            </tbody>
          </table>
          <p style="font-size:12px;color:#64748B;margin-top:16px;">Sent automatically by Ozon Dashboard.</p>
        </div>
      `;

      const info = await sendGmailWithRetry({
        user: settings.gmail_user,
        pass: settings.gmail_app_password,
        to: settings.recipients,
        subject: `${subjectPrefix}Ozon Morning Dispatch (${win.dateKey}) — ${totalOrders} orders (${accountBundles.length} stores)`,
        html,
        attachments: allAttachments,
      });
      if (info?.messageId) messageIds.push(info.messageId);
    } else {
      // Split into 1 email per account when combined attachments exceed 20 MB
      for (const bundle of accountBundles) {
        const html = `
          <div style="font-family:Segoe UI,Arial,sans-serif;max-width:640px;color:#0F172A;line-height:1.5;">
            <h2 style="margin:0 0 6px;color:#0C5D58;">Ozon Morning Dispatch (${bundle.accountName}) — ${win.dateKey}</h2>
            <p style="margin:0 0 14px;color:#475569;font-size:13px;">Window: <strong>${win.from} 10:30 AM</strong> &rarr; <strong>${win.to} 10:30 AM IST</strong></p>
            ${warningHtml}
            <p style="color:#065F46;background:#ECFDF5;border:1px solid #A7F3D0;padding:8px 12px;border-radius:8px;font-size:13px;">
              &#10003; <strong>${bundle.accountName}:</strong> ${bundle.orders} orders (Packaging: ${bundle.packaging}, Shipping: ${bundle.shipping}) &middot; Excel ${bundle.checks.excel.rows}r &middot; Manifest ${bundle.checks.manifest.pages}p &middot; List ${bundle.checks.productList.pages}p
            </p>
          </div>
        `;
        const info = await sendGmailWithRetry({
          user: settings.gmail_user,
          pass: settings.gmail_app_password,
          to: settings.recipients,
          subject: `${subjectPrefix}Ozon Dispatch [${bundle.accountName}] (${win.dateKey}) — ${bundle.orders} orders`,
          html,
          attachments: bundle.attachments,
        });
        if (info?.messageId) messageIds.push(info.messageId);
      }
    }

    const logEntry = {
      dateKey: win.dateKey,
      trigger,
      status: 'sent',
      orderCount: totalOrders,
      perAccount,
      verified: verifiedByAccount,
      syncErrors: uniqueSyncErrors,
      error: '',
      messageId: messageIds.join(', '),
      createdAt: new Date().toISOString(),
    };
    await db.collection(LOGS_COL).insertOne(logEntry);
    return logEntry;
  } catch (err) {
    const failEntry = {
      dateKey: win.dateKey,
      trigger,
      status: 'failed',
      orderCount: totalOrders,
      perAccount,
      verified: verifiedByAccount,
      syncErrors: uniqueSyncErrors,
      error: err.message || 'Dispatch failed',
      messageId: '',
      createdAt: new Date().toISOString(),
    };
    await db.collection(LOGS_COL).insertOne(failEntry).catch(() => {});
    throw err;
  }
}
