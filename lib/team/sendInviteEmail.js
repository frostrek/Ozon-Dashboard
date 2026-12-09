import nodemailer from 'nodemailer';
import { getMongoDb } from '../mongo';

async function resolveSmtpCredentials() {
  try {
    const db = await getMongoDb();
    const doc = await db.collection('app_dispatch_settings').findOne({ _id: 'default' });
    const user = String(doc?.smtpUser || process.env.GMAIL_USER || '').trim();
    const pass = String(doc?.smtpPass || process.env.GMAIL_APP_PASSWORD || '').trim();
    if (user && pass) return { user, pass };
  } catch {}
  const user = String(process.env.GMAIL_USER || '').trim();
  const pass = String(process.env.GMAIL_APP_PASSWORD || '').trim();
  if (user && pass) return { user, pass };
  return null;
}

export async function sendInviteEmail({ to, name, inviteUrl, accountNames, permissions }) {
  const creds = await resolveSmtpCredentials();
  if (!creds) {
    return { sent: false, reason: 'Gmail SMTP is not configured in Settings. Share the invite link manually.' };
  }

  const transporter = nodemailer.createTransport({
    host: 'smtp.gmail.com',
    port: 465,
    secure: true,
    auth: { user: creds.user, pass: creds.pass },
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 30_000,
  });

  const accountsLabel = accountNames.length ? accountNames.join(', ') : 'All Ozon Accounts';
  const scopeLabel = permissions.length ? permissions.join(', ') : 'orders, products, scraping';

  const html = `
    <div style="font-family:Inter,Segoe UI,Arial,sans-serif;max-width:540px;margin:0 auto;padding:24px;border:1px solid #E2ECEA;border-radius:12px;background:#FFFFFF;color:#0F2E2B;">
      <div style="display:flex;align-items:center;gap:10px;margin-bottom:16px;">
        <span style="display:inline-block;background:#10756F;color:#FFFFFF;font-weight:800;padding:6px 10px;border-radius:8px;font-size:14px;">Oz</span>
        <strong style="font-size:16px;">Ozon Fulfillment Dashboard</strong>
      </div>
      <h2 style="margin:0 0 10px;font-size:20px;color:#0F2E2B;">You&apos;re invited to Ozon Dashboard</h2>
      <p style="margin:0 0 14px;font-size:14px;line-height:1.55;color:#334155;">
        Hi ${name || 'there'}, you have been invited to manage <strong>${accountsLabel}</strong> (${scopeLabel}).
      </p>
      <p style="margin:18px 0;">
        <a href="${inviteUrl}" style="display:inline-block;background:#10756F;color:#FFFFFF;text-decoration:none;font-weight:700;padding:11px 20px;border-radius:8px;font-size:14px;">
          Accept Invite &amp; Set Password
        </a>
      </p>
      <p style="margin:14px 0 0;font-size:12px;color:#64748B;line-height:1.5;">
        Or copy this link into your browser:<br />
        <a href="${inviteUrl}" style="color:#10756F;word-break:break-all;">${inviteUrl}</a>
      </p>
      <p style="margin:16px 0 0;font-size:11.5px;color:#94A3B8;">This invite expires in 7 days.</p>
    </div>
  `;

  try {
    await transporter.sendMail({
      from: `"Ozon Dashboard" <${creds.user}>`,
      to,
      subject: `Invite to Ozon Dashboard (${accountsLabel})`,
      html,
    });
    return { sent: true };
  } catch (err) {
    return { sent: false, reason: err?.message || 'Could not send invite email.' };
  }
}
