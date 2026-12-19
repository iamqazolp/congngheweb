import { Hono } from 'hono';
import { z } from 'zod';
import {
  LoginRequestSchema,
  RegisterRequestSchema,
  UpdateProfileRequestSchema,
} from '@collabstudio/shared';
import type { AppContextEnv } from '../env';
import {
  generateId,
  generateSessionToken,
  hashPassword,
  pickAvatarColor,
  sha256Hex,
  verifyPassword,
} from '../lib/crypto';
import { getUserStats, logActivity, mapUserPublic, type UserRow } from '../lib/db';
import { parseJsonBody } from '../lib/validation';
import {
  clearSessionCookie,
  extractAuthToken,
  requireAuth,
  SESSION_TTL_MS,
  setSessionCookie,
} from '../middleware/auth';

const RegisterWithOptionalColorSchema = RegisterRequestSchema.extend({
  avatarColor: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, 'Invalid hex color')
    .optional(),
});

export const authRoutes = new Hono<AppContextEnv>();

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
    `INSERT INTO users (id, email, username, display_name, password_hash, password_salt, avatar_color, bio, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, '', ?, ?)`,
  )
    .bind(userId, normalizedEmail, username, displayName, hash, salt, chosenColor, now, now)
    .run();

  const token = generateSessionToken();
  const tokenHash = await sha256Hex(token);
  const sessionId = generateId();

  await c.env.DB.prepare(
    'INSERT INTO sessions (id, user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)',
  )
    .bind(sessionId, userId, tokenHash, now + SESSION_TTL_MS, now)
    .run();

  await logActivity(c.env.DB, {
    userId,
    action: 'user.registered',
    metadata: { username },
  });

  setSessionCookie(c, token);

  const userRow = await c.env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(userId).first<UserRow>();
  if (!userRow) {
    return c.json({ error: 'Failed to load created user' }, 500);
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

authRoutes.post('/login', async (c) => {
  const parsed = await parseJsonBody(c, LoginRequestSchema);
  if ('response' in parsed) return parsed.response;

  const { emailOrUsername, password } = parsed.data;
  const userRow = await c.env.DB.prepare(
    'SELECT * FROM users WHERE email = ? COLLATE NOCASE OR username = ? COLLATE NOCASE LIMIT 1',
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

  const now = Date.now();
  const token = generateSessionToken();
  const tokenHash = await sha256Hex(token);
  const sessionId = generateId();

  await c.env.DB.prepare(
    'INSERT INTO sessions (id, user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)',
  )
    .bind(sessionId, userRow.id, tokenHash, now + SESSION_TTL_MS, now)
    .run();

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
