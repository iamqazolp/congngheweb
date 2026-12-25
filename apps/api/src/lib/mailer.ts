import type { Env } from '../env';

export interface EmailSendResult {
  delivered: boolean;
  provider: 'resend' | 'dev-preview';
}

export function isMailConfigured(env: Env): boolean {
  return Boolean(env.RESEND_API_KEY && env.RESEND_API_KEY.trim().length > 0);
}

export function isGoogleOAuthConfigured(env: Env): boolean {
  return Boolean(
    env.GOOGLE_CLIENT_ID &&
      env.GOOGLE_CLIENT_ID.trim().length > 0 &&
      env.GOOGLE_CLIENT_SECRET &&
      env.GOOGLE_CLIENT_SECRET.trim().length > 0,
  );
}

export function resolveAppBaseUrl(env: Env, requestUrl: string): string {
  if (env.APP_BASE_URL && env.APP_BASE_URL.trim()) {
    return env.APP_BASE_URL.trim().replace(/\/+$/, '');
  }
  const url = new URL(requestUrl);
  // During local dev (wrangler on 8787 behind Vite proxy on 5173), prefer Vite origin if localhost:8787
  if (
    (url.hostname === '127.0.0.1' || url.hostname === 'localhost') &&
    url.port === '8787'
  ) {
    return 'http://localhost:5173';
  }
  return `${url.protocol}//${url.host}`;
}

async function sendViaResend(
  env: Env,
  params: { to: string; subject: string; html: string; text: string },
): Promise<EmailSendResult> {
  if (!isMailConfigured(env)) {
    return { delivered: false, provider: 'dev-preview' };
  }

  const from = env.MAIL_FROM?.trim() || 'CollabStudio <onboarding@resend.dev>';
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY!.trim()}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from,
      to: [params.to],
      subject: params.subject,
      html: params.html,
      text: params.text,
    }),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    console.error('[mailer] Resend API failed:', res.status, body);
    return { delivered: false, provider: 'resend' };
  }

  return { delivered: true, provider: 'resend' };
}

export async function sendVerificationEmail(
  env: Env,
  params: { to: string; displayName: string; code: string; verifyUrl: string },
): Promise<EmailSendResult> {
  const { to, displayName, code, verifyUrl } = params;
  const subject = `Verify your CollabStudio email (${code})`;
  const text = [
    `Hi ${displayName},`,
    '',
    `Your CollabStudio verification code is: ${code}`,
    '',
    `Or click this link to verify immediately: ${verifyUrl}`,
    '',
    'This code expires in 15 minutes.',
  ].join('\n');

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; color: #0F172A; max-width: 480px; margin: 0 auto; padding: 24px;">
      <h2 style="margin: 0 0 12px; font-size: 20px;">Verify your CollabStudio email</h2>
      <p style="margin: 0 0 16px; color: #475569; font-size: 14px; line-height: 1.55;">
        Hi ${displayName.replace(/[<>&]/g, '')}, enter the 6-digit code below to confirm your email address:
      </p>
      <div style="background: #F7F8FA; border: 1px solid #E2E8F0; border-radius: 8px; padding: 16px; text-align: center; font-family: monospace; font-size: 28px; font-weight: 700; letter-spacing: 0.25em; color: #1D4ED8; margin-bottom: 18px;">
        ${code}
      </div>
      <p style="margin: 0 0 20px; font-size: 14px; color: #475569;">
        Or click the button below to verify directly:
      </p>
      <a href="${verifyUrl}" style="display: inline-block; background: #1D4ED8; color: #FFFFFF; text-decoration: none; padding: 10px 18px; border-radius: 6px; font-size: 14px; font-weight: 600;">
        Verify email
      </a>
      <p style="margin: 20px 0 0; font-size: 12px; color: #64748B;">
        This code expires in 15 minutes. If you didn't request this, you can safely ignore this email.
      </p>
    </div>
  `;

  return sendViaResend(env, { to, subject, html, text });
}

export async function sendPasswordResetEmail(
  env: Env,
  params: { to: string; displayName: string; code: string; resetUrl: string },
): Promise<EmailSendResult> {
  const { to, displayName, code, resetUrl } = params;
  const subject = `Reset your CollabStudio password (${code})`;
  const text = [
    `Hi ${displayName},`,
    '',
    `Your CollabStudio password reset code is: ${code}`,
    '',
    `Or click this link to reset your password: ${resetUrl}`,
    '',
    'This code expires in 15 minutes. If you did not request a password reset, ignore this email.',
  ].join('\n');

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; color: #0F172A; max-width: 480px; margin: 0 auto; padding: 24px;">
      <h2 style="margin: 0 0 12px; font-size: 20px;">Reset your password</h2>
      <p style="margin: 0 0 16px; color: #475569; font-size: 14px; line-height: 1.55;">
        Hi ${displayName.replace(/[<>&]/g, '')}, use this 6-digit code to choose a new CollabStudio password:
      </p>
      <div style="background: #F7F8FA; border: 1px solid #E2E8F0; border-radius: 8px; padding: 16px; text-align: center; font-family: monospace; font-size: 28px; font-weight: 700; letter-spacing: 0.25em; color: #C2410C; margin-bottom: 18px;">
        ${code}
      </div>
      <a href="${resetUrl}" style="display: inline-block; background: #1D4ED8; color: #FFFFFF; text-decoration: none; padding: 10px 18px; border-radius: 6px; font-size: 14px; font-weight: 600;">
        Reset password
      </a>
      <p style="margin: 20px 0 0; font-size: 12px; color: #64748B;">
        This code expires in 15 minutes and will sign you out of other devices once used.
      </p>
    </div>
  `;

  return sendViaResend(env, { to, subject, html, text });
}
