import { Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { z } from 'zod';
import {
  ForgotPasswordRequestSchema,
  GuestLoginRequestSchema,
  LoginRequestSchema,
  RegisterRequestSchema,
  ResendVerificationRequestSchema,
  ResetPasswordRequestSchema,
  UpdateProfileRequestSchema,
  UpgradeGuestRequestSchema,
  VerifyEmailRequestSchema,
  type ActiveSessionInfo,
  type DevEmailCodeHint,
} from '@collabstudio/shared';
import type { AppContextEnv } from '../env';
import {
  generateId,
  generateOtpCode,
  generateSessionToken,
  hashPassword,
  pickAvatarColor,
  sha256Hex,
  verifyPassword,
} from '../lib/crypto';
import { getUserStats, logActivity, mapUserPublic, type UserRow } from '../lib/db';
import {
  isGoogleOAuthConfigured,
  isMailConfigured,
  resolveAppBaseUrl,
  sendPasswordResetEmail,
  sendVerificationEmail,
} from '../lib/mailer';
import { parseJsonBody } from '../lib/validation';
import {
  clearSessionCookie,
  extractAuthToken,
  optionalAuth,
  requireAuth,
  SESSION_TTL_MS,
  setSessionCookie,
} from '../middleware/auth';

const TOKEN_TTL_MS = 15 * 60 * 1000; // 15 minutes
const OAUTH_STATE_COOKIE = 'collab_oauth_state';

const RegisterWithOptionalColorSchema = RegisterRequestSchema.extend({
  avatarColor: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, 'Invalid hex color')
    .optional(),
});

async function issueEmailVerification(
  c: { env: AppContextEnv['Bindings']; req: { url: string } },
  user: { id: string; email: string; displayName: string },
): Promise<{ devVerification?: DevEmailCodeHint }> {
  const now = Date.now();
  const expiresAt = now + TOKEN_TTL_MS;
  const code = generateOtpCode();
  const rawToken = generateSessionToken();
  const codeHash = await sha256Hex(code);
  const tokenHash = await sha256Hex(rawToken);
  const recordId = generateId();

  // Invalidate prior unused tokens for this user
  await c.env.DB.prepare(
    'UPDATE email_verification_tokens SET used_at = ? WHERE user_id = ? AND used_at IS NULL',
  )
    .bind(now, user.id)
    .run();

  await c.env.DB.prepare(
    `INSERT INTO email_verification_tokens (id, user_id, email, code_hash, token_hash, expires_at, used_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, NULL, ?)`,
  )
    .bind(recordId, user.id, user.email.toLowerCase(), codeHash, tokenHash, expiresAt, now)
    .run();

  const appBase = resolveAppBaseUrl(c.env, c.req.url);
  const verifyUrl = `${appBase}/verify-email?token=${encodeURIComponent(rawToken)}`;
  const delivery = await sendVerificationEmail(c.env, {
    to: user.email,
    displayName: user.displayName,
    code,
    verifyUrl,
  });

  if (!delivery.delivered) {
    return {
      devVerification: {
        code,
        url: verifyUrl,
        expiresAt,
      },
    };
  }
  return {};
}

function describeUserAgent(ua: string): string {
  const s = ua.trim();
  if (!s) return 'Unknown device';
  let browser = 'Browser';
  if (/Edg\//i.test(s)) browser = 'Edge';
  else if (/Chrome\//i.test(s) && !/Chromium/i.test(s)) browser = 'Chrome';
  else if (/Firefox\//i.test(s)) browser = 'Firefox';
  else if (/Safari\//i.test(s) && !/Chrome\//i.test(s)) browser = 'Safari';
  else if (/curl\//i.test(s)) browser = 'curl';
  else if (/Playwright|HeadlessChrome/i.test(s)) browser = 'Headless Chrome';

  let os = '';
  if (/Macintosh|Mac OS X/i.test(s)) os = 'macOS';
  else if (/Windows/i.test(s)) os = 'Windows';
  else if (/iPhone|iPad|iOS/i.test(s)) os = 'iOS';
  else if (/Android/i.test(s)) os = 'Android';
  else if (/Linux/i.test(s)) os = 'Linux';

  return os ? `${browser} on ${os}` : browser;
}

async function createSessionForUser(
  db: D1Database,
  userId: string,
  userAgent = '',
): Promise<{ token: string; sessionId: string }> {
  const now = Date.now();
  const token = generateSessionToken();
  const tokenHash = await sha256Hex(token);
  const sessionId = generateId();
  const safeUa = userAgent.slice(0, 256);

  await db
    .prepare(
      'INSERT INTO sessions (id, user_id, token_hash, user_agent, last_seen_at, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    )
    .bind(sessionId, userId, tokenHash, safeUa, now, now + SESSION_TTL_MS, now)
    .run();

  return { token, sessionId };
}

function sanitizeUsernameFromEmail(email: string, name?: string): string {
  const seed = (name || email.split('@')[0] || 'user')
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '.')
    .replace(/^\.+|\.+$/g, '')
    .slice(0, 22);
  return seed.length >= 3 ? seed : `user.${seed || 'studio'}`;
}

async function allocateUniqueUsername(db: D1Database, base: string): Promise<string> {
  let candidate = base.slice(0, 32);
  for (let i = 0; i < 8; i++) {
    const exists = await db
      .prepare('SELECT id FROM users WHERE username = ? COLLATE NOCASE LIMIT 1')
      .bind(candidate)
      .first<{ id: string }>();
    if (!exists) return candidate;
    const suffix = Math.floor(1000 + Math.random() * 9000);
    candidate = `${base.slice(0, 26)}_${suffix}`;
  }
  return `user_${generateId().slice(0, 8)}`;
}

export const authRoutes = new Hono<AppContextEnv>();

authRoutes.get('/providers', (c) => {
  return c.json({
    googleEnabled: false,
    mailConfigured: isMailConfigured(c.env),
  });
});

authRoutes.post('/register', async (c) => {
  const parsed = await parseJsonBody(c, RegisterWithOptionalColorSchema);
  if ('response' in parsed) return parsed.response;

  const { email, username, displayName, password, avatarColor } = parsed.data;
  const normalizedEmail = email.toLowerCase();
  const normalizedUsername = username.toLowerCase();

  const existing = await c.env.DB.prepare(
    'SELECT id, email, username FROM users WHERE email = ? COLLATE NOCASE OR username = ? COLLATE NOCASE LIMIT 1',
  )
    .bind(normalizedEmail, normalizedUsername)
    .first<{ id: string; email: string; username: string }>();

  if (existing) {
    if (existing.email.toLowerCase() === normalizedEmail) {
      return c.json({ error: 'An account with this email already exists', code: 'EMAIL_TAKEN' }, 409);
    }
    return c.json({ error: 'This username is already taken', code: 'USERNAME_TAKEN' }, 409);
  }

  const userId = generateId();
  const now = Date.now();
  const { hash, salt } = await hashPassword(password);
  const chosenColor = avatarColor ?? pickAvatarColor(normalizedUsername || normalizedEmail);

  await c.env.DB.prepare(
    `INSERT INTO users (id, email, username, display_name, password_hash, password_salt, avatar_color, bio, email_verified, is_guest, auth_provider, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, '', 0, 0, 'local', ?, ?)`,
  )
    .bind(userId, normalizedEmail, username, displayName, hash, salt, chosenColor, now, now)
    .run();

  const { token } = await createSessionForUser(c.env.DB, userId, c.req.header('User-Agent') ?? '');

  await logActivity(c.env.DB, {
    userId,
    action: 'user.registered',
    metadata: { username, email: normalizedEmail },
  });

  setSessionCookie(c, token);

  const userRow = await c.env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(userId).first<UserRow>();
  if (!userRow) {
    return c.json({ error: 'Failed to load created user' }, 500);
  }

  const { devVerification } = await issueEmailVerification(c, {
    id: userId,
    email: normalizedEmail,
    displayName,
  });

  const stats = await getUserStats(c.env.DB, userId);

  return c.json(
    {
      token,
      user: mapUserPublic(userRow),
      stats,
      verificationRequired: true,
      ...(devVerification ? { devVerification } : {}),
    },
    201,
  );
});

authRoutes.post('/verify-email', optionalAuth, async (c) => {
  const parsed = await parseJsonBody(c, VerifyEmailRequestSchema);
  if ('response' in parsed) return parsed.response;

  const currentUser = c.get('user');
  const { email, code, token } = parsed.data;
  const now = Date.now();

  let row: {
    id: string;
    user_id: string;
    email: string;
    expires_at: number;
    used_at: number | null;
  } | null = null;

  if (token) {
    const tokenHash = await sha256Hex(token);
    row = await c.env.DB.prepare(
      'SELECT id, user_id, email, expires_at, used_at FROM email_verification_tokens WHERE token_hash = ? LIMIT 1',
    )
      .bind(tokenHash)
      .first();
  } else if (code) {
    const targetEmail = (email ?? currentUser?.email ?? '').trim().toLowerCase();
    if (!targetEmail) {
      return c.json({ error: 'Email address is required with verification code' }, 400);
    }
    const codeHash = await sha256Hex(code);
    row = await c.env.DB.prepare(
      `SELECT id, user_id, email, expires_at, used_at
       FROM email_verification_tokens
       WHERE email = ? COLLATE NOCASE AND code_hash = ? AND used_at IS NULL
       ORDER BY created_at DESC
       LIMIT 1`,
    )
      .bind(targetEmail, codeHash)
      .first();
  }

  if (!row || row.used_at !== null) {
    return c.json({ error: 'Invalid or already used verification code', code: 'INVALID_CODE' }, 400);
  }
  if (row.expires_at < now) {
    return c.json({ error: 'Verification code has expired. Request a new code.', code: 'EXPIRED_CODE' }, 400);
  }

  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE users SET email_verified = 1, updated_at = ? WHERE id = ?').bind(
      now,
      row.user_id,
    ),
    c.env.DB.prepare('UPDATE email_verification_tokens SET used_at = ? WHERE user_id = ? AND used_at IS NULL').bind(
      now,
      row.user_id,
    ),
  ]);

  await logActivity(c.env.DB, {
    userId: row.user_id,
    action: 'user.email_verified',
    metadata: { email: row.email },
  });

  const updated = await c.env.DB.prepare('SELECT * FROM users WHERE id = ?')
    .bind(row.user_id)
    .first<UserRow>();
  if (!updated) {
    return c.json({ error: 'User not found' }, 404);
  }

  const stats = await getUserStats(c.env.DB, updated.id);
  return c.json({ ok: true, user: mapUserPublic(updated), stats });
});

authRoutes.post('/resend-verification', optionalAuth, async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const parsed = ResendVerificationRequestSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Invalid email address' }, 400);
  }

  const currentUser = c.get('user');
  const lookupEmail = parsed.data.email?.toLowerCase() ?? currentUser?.email?.toLowerCase();
  if (!lookupEmail) {
    return c.json({ error: 'Email address is required' }, 400);
  }

  const userRow = await c.env.DB.prepare(
    'SELECT * FROM users WHERE email = ? COLLATE NOCASE AND is_guest = 0 LIMIT 1',
  )
    .bind(lookupEmail)
    .first<UserRow>();

  if (!userRow) {
    // Avoid user enumeration
    return c.json({ ok: true, message: 'If an account exists, a new verification code was sent.' });
  }

  if (userRow.email_verified) {
    return c.json({ ok: true, alreadyVerified: true, message: 'Email is already verified.' });
  }

  const { devVerification } = await issueEmailVerification(c, {
    id: userRow.id,
    email: userRow.email,
    displayName: userRow.display_name,
  });

  return c.json({
    ok: true,
    message: 'Verification email sent.',
    ...(devVerification ? { devVerification } : {}),
  });
});

authRoutes.post('/forgot-password', async (c) => {
  const parsed = await parseJsonBody(c, ForgotPasswordRequestSchema);
  if ('response' in parsed) return parsed.response;

  const email = parsed.data.email.toLowerCase();
  const userRow = await c.env.DB.prepare(
    'SELECT * FROM users WHERE email = ? COLLATE NOCASE AND is_guest = 0 LIMIT 1',
  )
    .bind(email)
    .first<UserRow>();

  const genericMessage = 'If an account matches that email, we sent a 6-digit password reset code.';
  if (!userRow) {
    return c.json({ ok: true, message: genericMessage });
  }

  const now = Date.now();
  const expiresAt = now + TOKEN_TTL_MS;
  const code = generateOtpCode();
  const rawToken = generateSessionToken();
  const codeHash = await sha256Hex(code);
  const tokenHash = await sha256Hex(rawToken);
  const recordId = generateId();

  await c.env.DB.prepare(
    'UPDATE password_reset_tokens SET used_at = ? WHERE user_id = ? AND used_at IS NULL',
  )
    .bind(now, userRow.id)
    .run();

  await c.env.DB.prepare(
    `INSERT INTO password_reset_tokens (id, user_id, email, code_hash, token_hash, expires_at, used_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, NULL, ?)`,
  )
    .bind(recordId, userRow.id, userRow.email.toLowerCase(), codeHash, tokenHash, expiresAt, now)
    .run();

  const appBase = resolveAppBaseUrl(c.env, c.req.url);
  const resetUrl = `${appBase}/reset-password?token=${encodeURIComponent(rawToken)}`;
  const delivery = await sendPasswordResetEmail(c.env, {
    to: userRow.email,
    displayName: userRow.display_name,
    code,
    resetUrl,
  });

  return c.json({
    ok: true,
    message: genericMessage,
    ...(!delivery.delivered ? { devReset: { code, url: resetUrl, expiresAt } } : {}),
  });
});

authRoutes.post('/reset-password', async (c) => {
  const parsed = await parseJsonBody(c, ResetPasswordRequestSchema);
  if ('response' in parsed) return parsed.response;

  const { email, code, token, newPassword } = parsed.data;
  const now = Date.now();

  let row: {
    id: string;
    user_id: string;
    email: string;
    expires_at: number;
    used_at: number | null;
  } | null = null;

  if (token) {
    const tokenHash = await sha256Hex(token);
    row = await c.env.DB.prepare(
      'SELECT id, user_id, email, expires_at, used_at FROM password_reset_tokens WHERE token_hash = ? LIMIT 1',
    )
      .bind(tokenHash)
      .first();
  } else if (email && code) {
    const codeHash = await sha256Hex(code);
    row = await c.env.DB.prepare(
      `SELECT id, user_id, email, expires_at, used_at
       FROM password_reset_tokens
       WHERE email = ? COLLATE NOCASE AND code_hash = ? AND used_at IS NULL
       ORDER BY created_at DESC
       LIMIT 1`,
    )
      .bind(email.toLowerCase(), codeHash)
      .first();
  }

  if (!row || row.used_at !== null) {
    return c.json({ error: 'Invalid or already used reset code', code: 'INVALID_RESET_CODE' }, 400);
  }
  if (row.expires_at < now) {
    return c.json({ error: 'Reset code has expired. Please request a new one.', code: 'EXPIRED_RESET_CODE' }, 400);
  }

  const { hash, salt } = await hashPassword(newPassword);

  await c.env.DB.batch([
    c.env.DB.prepare(
      'UPDATE users SET password_hash = ?, password_salt = ?, email_verified = 1, updated_at = ? WHERE id = ?',
    ).bind(hash, salt, now, row.user_id),
    c.env.DB.prepare(
      'UPDATE password_reset_tokens SET used_at = ? WHERE user_id = ? AND used_at IS NULL',
    ).bind(now, row.user_id),
    // Revoke all existing sessions for security after password reset
    c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(row.user_id),
  ]);

  await logActivity(c.env.DB, {
    userId: row.user_id,
    action: 'user.password_reset',
    metadata: { email: row.email },
  });

  clearSessionCookie(c);
  return c.json({ ok: true, message: 'Password updated. You can now sign in with your new password.' });
});

authRoutes.post('/guest', async (c) => {
  const rawBody = await c.req.json().catch(() => ({}));
  const parsed = GuestLoginRequestSchema.safeParse(rawBody);
  const customName = parsed.success ? parsed.data.displayName : undefined;

  const userId = generateId();
  const short = userId.replace(/-/g, '').slice(0, 8);
  const tag = String(Math.floor(1000 + Math.random() * 9000));
  const username = `guest_${short}`;
  const email = `guest-${short}@guest.collabstudio.local`;
  const displayName = customName || `Guest #${tag}`;
  const chosenColor = pickAvatarColor(username);
  const now = Date.now();
  const randomPass = generateSessionToken();
  const { hash, salt } = await hashPassword(randomPass);

  await c.env.DB.prepare(
    `INSERT INTO users (id, email, username, display_name, password_hash, password_salt, avatar_color, bio, email_verified, is_guest, auth_provider, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, '', 0, 1, 'guest', ?, ?)`,
  )
    .bind(userId, email, username, displayName, hash, salt, chosenColor, now, now)
    .run();

  const { token } = await createSessionForUser(c.env.DB, userId, c.req.header('User-Agent') ?? '');
  setSessionCookie(c, token);

  const userRow = await c.env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(userId).first<UserRow>();
  if (!userRow) {
    return c.json({ error: 'Failed to create guest session' }, 500);
  }

  const stats = await getUserStats(c.env.DB, userId);
  return c.json(
    {
      token,
      user: mapUserPublic(userRow),
      stats,
    },
    201,
  );
});

authRoutes.post('/upgrade-guest', requireAuth, async (c) => {
  const user = c.get('user')!;
  if (!user.isGuest) {
    return c.json({ error: 'Account is already registered' }, 400);
  }

  const parsed = await parseJsonBody(c, UpgradeGuestRequestSchema);
  if ('response' in parsed) return parsed.response;

  const { email, username, displayName, password } = parsed.data;
  const normalizedEmail = email.toLowerCase();
  const normalizedUsername = username.toLowerCase();

  const existing = await c.env.DB.prepare(
    'SELECT id, email, username FROM users WHERE (email = ? COLLATE NOCASE OR username = ? COLLATE NOCASE) AND id != ? LIMIT 1',
  )
    .bind(normalizedEmail, normalizedUsername, user.id)
    .first<{ id: string; email: string; username: string }>();

  if (existing) {
    if (existing.email.toLowerCase() === normalizedEmail) {
      return c.json({ error: 'An account with this email already exists', code: 'EMAIL_TAKEN' }, 409);
    }
    return c.json({ error: 'This username is already taken', code: 'USERNAME_TAKEN' }, 409);
  }

  const { hash, salt } = await hashPassword(password);
  const now = Date.now();

  await c.env.DB.prepare(
    `UPDATE users
     SET email = ?, username = ?, display_name = ?, password_hash = ?, password_salt = ?,
         is_guest = 0, email_verified = 0, auth_provider = 'local', updated_at = ?
     WHERE id = ?`,
  )
    .bind(normalizedEmail, username, displayName, hash, salt, now, user.id)
    .run();

  await logActivity(c.env.DB, {
    userId: user.id,
    action: 'user.guest_upgraded',
    metadata: { username, email: normalizedEmail },
  });

  const { devVerification } = await issueEmailVerification(c, {
    id: user.id,
    email: normalizedEmail,
    displayName,
  });

  const updated = await c.env.DB.prepare('SELECT * FROM users WHERE id = ?')
    .bind(user.id)
    .first<UserRow>();
  const stats = await getUserStats(c.env.DB, user.id);

  return c.json({
    user: mapUserPublic(updated!),
    stats,
    verificationRequired: true,
    ...(devVerification ? { devVerification } : {}),
  });
});

authRoutes.post('/login', async (c) => {
  const parsed = await parseJsonBody(c, LoginRequestSchema);
  if ('response' in parsed) return parsed.response;

  const { emailOrUsername, password } = parsed.data;
  const userRow = await c.env.DB.prepare(
    'SELECT * FROM users WHERE (email = ? COLLATE NOCASE OR username = ? COLLATE NOCASE) AND is_guest = 0 LIMIT 1',
  )
    .bind(emailOrUsername, emailOrUsername)
    .first<UserRow>();

  if (!userRow) {
    return c.json({ error: 'Invalid credentials', code: 'INVALID_CREDENTIALS' }, 401);
  }

  const valid = await verifyPassword(password, userRow.password_hash, userRow.password_salt);
  if (!valid) {
    return c.json({ error: 'Invalid credentials', code: 'INVALID_CREDENTIALS' }, 401);
  }

  const { token } = await createSessionForUser(c.env.DB, userRow.id, c.req.header('User-Agent') ?? '');
  setSessionCookie(c, token);

  const stats = await getUserStats(c.env.DB, userRow.id);

  return c.json({
    token,
    user: mapUserPublic(userRow),
    stats,
  });
});

authRoutes.post('/logout', async (c) => {
  const token = extractAuthToken(c);
  if (token) {
    const tokenHash = await sha256Hex(token);
    await c.env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(tokenHash).run();
  }
  clearSessionCookie(c);
  return c.json({ ok: true });
});

authRoutes.get('/me', requireAuth, async (c) => {
  const user = c.get('user')!;
  const stats = await getUserStats(c.env.DB, user.id);
  return c.json({ user, stats });
});

authRoutes.patch('/profile', requireAuth, async (c) => {
  const user = c.get('user')!;
  const parsed = await parseJsonBody(c, UpdateProfileRequestSchema);
  if ('response' in parsed) return parsed.response;

  const { displayName, bio, avatarColor, currentPassword, newPassword } = parsed.data;
  const now = Date.now();

  if (newPassword && !currentPassword) {
    return c.json(
      { error: 'Current password is required to set a new password', code: 'CURRENT_PASSWORD_REQUIRED' },
      400,
    );
  }

  const updates: string[] = [];
  const params: (string | number)[] = [];

  if (displayName !== undefined) {
    updates.push('display_name = ?');
    params.push(displayName);
  }
  if (bio !== undefined) {
    updates.push('bio = ?');
    params.push(bio);
  }
  if (avatarColor !== undefined) {
    updates.push('avatar_color = ?');
    params.push(avatarColor);
  }

  if (newPassword) {
    const row = await c.env.DB.prepare('SELECT password_hash, password_salt FROM users WHERE id = ?')
      .bind(user.id)
      .first<{ password_hash: string; password_salt: string }>();

    if (!row) {
      return c.json({ error: 'User not found' }, 404);
    }

    const ok = await verifyPassword(currentPassword!, row.password_hash, row.password_salt);
    if (!ok) {
      return c.json({ error: 'Current password is incorrect', code: 'INVALID_CURRENT_PASSWORD' }, 400);
    }

    const { hash, salt } = await hashPassword(newPassword);
    updates.push('password_hash = ?', 'password_salt = ?');
    params.push(hash, salt);
  }

  if (updates.length > 0) {
    updates.push('updated_at = ?');
    params.push(now, user.id);
    await c.env.DB.prepare(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`)
      .bind(...params)
      .run();
  }

  const updated = await c.env.DB.prepare('SELECT * FROM users WHERE id = ?')
    .bind(user.id)
    .first<UserRow>();
  if (!updated) {
    return c.json({ error: 'User not found' }, 404);
  }

  const stats = await getUserStats(c.env.DB, user.id);
  return c.json({ user: mapUserPublic(updated), stats });
});

authRoutes.get('/sessions', requireAuth, async (c) => {
  const user = c.get('user')!;
  const currentSessionId = c.get('sessionId');
  const now = Date.now();

  const { results } = await c.env.DB.prepare(
    `SELECT id, user_agent, last_seen_at, created_at, expires_at
     FROM sessions
     WHERE user_id = ? AND expires_at > ?
     ORDER BY COALESCE(last_seen_at, created_at) DESC`,
  )
    .bind(user.id, now)
    .all<{
      id: string;
      user_agent: string | null;
      last_seen_at: number | null;
      created_at: number;
      expires_at: number;
    }>();

  const sessions: ActiveSessionInfo[] = (results ?? []).map((row) => {
    const ua = row.user_agent ?? '';
    return {
      id: row.id,
      userAgent: ua,
      deviceLabel: describeUserAgent(ua),
      createdAt: row.created_at,
      lastSeenAt: row.last_seen_at ?? row.created_at,
      expiresAt: row.expires_at,
      isCurrent: row.id === currentSessionId,
    };
  });

  return c.json({ sessions });
});

authRoutes.delete('/sessions/:sessionId', requireAuth, async (c) => {
  const user = c.get('user')!;
  const sessionId = c.req.param('sessionId');
  const currentSessionId = c.get('sessionId');

  const existing = await c.env.DB.prepare(
    'SELECT id FROM sessions WHERE id = ? AND user_id = ?',
  )
    .bind(sessionId, user.id)
    .first<{ id: string }>();

  if (!existing) {
    return c.json({ error: 'Session not found' }, 404);
  }

  await c.env.DB.prepare('DELETE FROM sessions WHERE id = ? AND user_id = ?')
    .bind(sessionId, user.id)
    .run();

  if (sessionId === currentSessionId) {
    clearSessionCookie(c);
  }

  return c.json({ ok: true, revokedCurrent: sessionId === currentSessionId });
});

authRoutes.post('/sessions/revoke-others', requireAuth, async (c) => {
  const user = c.get('user')!;
  const currentSessionId = c.get('sessionId');
  if (!currentSessionId) {
    return c.json({ error: 'Current session unavailable' }, 400);
  }

  const res = await c.env.DB.prepare(
    'DELETE FROM sessions WHERE user_id = ? AND id != ?',
  )
    .bind(user.id, currentSessionId)
    .run();

  return c.json({ ok: true, revokedCount: res.meta?.changes ?? 0 });
});
