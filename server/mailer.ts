import nodemailer from 'nodemailer';

export interface SmtpConfigStatus {
  configured: boolean;
  host: string;
  port: number;
  secure: boolean;
  allowInvalidCert: boolean;
  from: string;
}

export function getSmtpStatus(): SmtpConfigStatus {
  const host = (process.env.SMTP_HOST || '').trim();
  const port = Number(process.env.SMTP_PORT || 587);
  const secure = process.env.SMTP_SECURE === 'true';
  const from = (process.env.SMTP_FROM || 'taskman <noreply@example.com>').trim();
  const isLoopback = ['127.0.0.1', 'localhost', '::1'].includes(host.toLowerCase());
  const allowInvalidCert =
    process.env.SMTP_ALLOW_INVALID_CERT === 'true' ||
    process.env.SMTP_TLS_REJECT_UNAUTHORIZED === 'false' ||
    (isLoopback && process.env.SMTP_TLS_REJECT_UNAUTHORIZED !== 'true');

  return {
    configured: Boolean(host),
    host,
    port: Number.isFinite(port) ? port : 587,
    secure,
    allowInvalidCert,
    from,
  };
}

function createTransporter() {
  const status = getSmtpStatus();
  if (!status.configured) return null;

  const user = (process.env.SMTP_USER || '').trim();
  const pass = process.env.SMTP_PASS || '';
  const ignoreTLS = process.env.SMTP_IGNORE_TLS === 'true';

  return nodemailer.createTransport({
    host: status.host,
    port: status.port,
    secure: status.secure,
    auth: user ? { user, pass } : undefined,
    ...(ignoreTLS ? { ignoreTLS: true } : {}),
    ...(status.allowInvalidCert ? { tls: { rejectUnauthorized: false } } : {}),
  });
}

export async function sendPasswordResetEmail(
  toEmail: string,
  userName: string,
  resetUrl: string
): Promise<{ sent: boolean; mode: 'smtp' | 'unconfigured' }> {
  const transporter = createTransporter();
  const status = getSmtpStatus();

  if (!transporter) {
    console.info(`[taskman][mail] SMTP_HOST is not configured. Password reset requested for ${toEmail}.`);
    return { sent: false, mode: 'unconfigured' };
  }

  await transporter.sendMail({
    from: status.from,
    to: toEmail,
    subject: 'Reset your taskman password',
    text: [
      `Hello ${userName},`,
      '',
      'A password reset was requested for your taskman account.',
      'Open the link below within 60 minutes to choose a new password:',
      '',
      resetUrl,
      '',
      'If you did not request this, you can safely ignore this message.',
    ].join('\n'),
    html: `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; max-width: 520px; margin: 0 auto; padding: 24px; color: #0f172a;">
        <h2 style="margin: 0 0 12px; font-size: 20px;">Reset your taskman password</h2>
        <p style="margin: 0 0 16px; font-size: 14px; line-height: 1.6; color: #334155;">
          Hello ${escapeHtml(userName)}, a password reset was requested for your account.
        </p>
        <p style="margin: 0 0 24px;">
          <a href="${escapeHtml(resetUrl)}" style="display: inline-block; background: #2563eb; color: #ffffff; text-decoration: none; font-weight: 600; font-size: 14px; padding: 10px 18px; border-radius: 8px;">
            Reset Password
          </a>
        </p>
        <p style="margin: 0; font-size: 12px; color: #64748b;">
          This link expires in 60 minutes. If you did not request this reset, please ignore this email.
        </p>
      </div>
    `,
  });

  return { sent: true, mode: 'smtp' };
}

export async function sendTestEmail(toEmail: string): Promise<void> {
  const transporter = createTransporter();
  const status = getSmtpStatus();
  if (!transporter) {
    throw new Error('SMTP_HOST is not configured in .env.');
  }
  await transporter.verify();
  await transporter.sendMail({
    from: status.from,
    to: toEmail,
    subject: 'taskman SMTP test message',
    text: 'Your taskman mail server configuration in .env is working properly.',
  });
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
