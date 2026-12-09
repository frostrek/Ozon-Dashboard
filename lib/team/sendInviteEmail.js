import nodemailer from 'nodemailer';
import { getDispatchSettings } from '../orders/morningDispatch';

async function resolveSmtpCredentials() {
  try {
    const settings = await getDispatchSettings();
    const user = String(settings?.gmail_user || process.env.GMAIL_USER || '').trim();
    const pass = String(settings?.gmail_app_password || process.env.GMAIL_APP_PASSWORD || '').trim();
    if (user && pass) return { user, pass };
  } catch {}
  const user = String(process.env.GMAIL_USER || '').trim();
  const pass = String(process.env.GMAIL_APP_PASSWORD || '').trim();
  if (user && pass) return { user, pass };
  return null;
}

const PERMISSION_LABELS = {
  orders: 'Orders & Labels',
  products: 'Inventory / Products',
  scraping: 'Product Scraping',
};

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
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
  const friendlyPerms = (permissions.length ? permissions : ['orders', 'products', 'scraping'])
    .map((p) => PERMISSION_LABELS[p] || p)
    .join(' · ');

  const safeName = escapeHtml(name || 'there');
  const safeAccounts = escapeHtml(accountsLabel);
  const safePerms = escapeHtml(friendlyPerms);
  const safeUrl = escapeHtml(inviteUrl);

  const html = `
  <!DOCTYPE html>
  <html lang="en">
  <body style="margin:0;padding:0;background-color:#F3F7F6;font-family:Inter,'Segoe UI',Roboto,Arial,sans-serif;color:#0F2E2B;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#F3F7F6;padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;width:100%;background-color:#FFFFFF;border:1px solid #D8E6E4;border-radius:14px;overflow:hidden;">
            <!-- Header -->
            <tr>
              <td style="background-color:#10756F;padding:20px 28px;">
                <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                  <tr>
                    <td style="padding-right:12px;vertical-align:middle;">
                      <span style="display:inline-block;background-color:#FFFFFF;color:#10756F;font-weight:800;font-size:15px;line-height:1;padding:8px 10px;border-radius:8px;">Oz</span>
                    </td>
                    <td style="vertical-align:middle;">
                      <div style="color:#FFFFFF;font-size:16px;font-weight:700;line-height:1.25;">Ozon Fulfillment Dashboard</div>
                      <div style="color:#CCFBF1;font-size:12px;font-weight:500;line-height:1.3;margin-top:2px;">Team Access Invitation</div>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>

            <!-- Body -->
            <tr>
              <td style="padding:28px;">
                <h1 style="margin:0 0 10px;font-size:21px;font-weight:700;color:#0F2E2B;line-height:1.3;">
                  You&apos;re invited to join the dashboard
                </h1>
                <p style="margin:0 0 20px;font-size:14.5px;line-height:1.6;color:#334155;">
                  Hi ${safeName},<br />
                  You have been invited to collaborate on the Ozon Fulfillment Dashboard. Set up your password below to get started.
                </p>

                <!-- Access Summary Box -->
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#F8FBFA;border:1px solid #E2ECEA;border-radius:10px;margin-bottom:24px;">
                  <tr>
                    <td style="padding:14px 18px;border-bottom:1px solid #E2ECEA;">
                      <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:#5A7572;margin-bottom:4px;">Assigned Store Accounts</div>
                      <div style="font-size:14px;font-weight:700;color:#0F2E2B;">${safeAccounts}</div>
                    </td>
                  </tr>
                  <tr>
                    <td style="padding:14px 18px;">
                      <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:#5A7572;margin-bottom:4px;">Permissions</div>
                      <div style="font-size:13.5px;font-weight:600;color:#10756F;">${safePerms}</div>
                    </td>
                  </tr>
                </table>

                <!-- CTA Button -->
                <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:24px;">
                  <tr>
                    <td align="center" style="background-color:#10756F;border-radius:9px;">
                      <a href="${safeUrl}" style="display:inline-block;padding:13px 26px;font-size:14.5px;font-weight:700;color:#FFFFFF;text-decoration:none;border-radius:9px;">
                        Accept Invite &amp; Set Password
                      </a>
                    </td>
                  </tr>
                </table>

                <!-- Fallback Link -->
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#F8FAFC;border:1px dashed #CBD5E1;border-radius:8px;">
                  <tr>
                    <td style="padding:12px 14px;">
                      <div style="font-size:12px;font-weight:600;color:#475569;margin-bottom:4px;">Or copy and paste this link into your browser:</div>
                      <a href="${safeUrl}" style="font-size:12px;color:#10756F;word-break:break-all;text-decoration:underline;">${safeUrl}</a>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>

            <!-- Footer -->
            <tr>
              <td style="padding:16px 28px;background-color:#F8FBFA;border-top:1px solid #EDF3F2;">
                <p style="margin:0;font-size:12px;color:#64748B;line-height:1.5;">
                  This invitation link expires in <strong>7 days</strong>. If you weren&apos;t expecting this invite, you can safely ignore this email.
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
  </html>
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
