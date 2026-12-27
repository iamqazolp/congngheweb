import type { Context, MiddlewareHandler } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { HTTPException } from 'hono/http-exception';
import type { UserPublic } from '@collabstudio/shared';
import type { AppContextEnv } from '../env';
import { sha256Hex } from '../lib/crypto';
import { mapUserPublic, type UserRow } from '../lib/db';

export const SESSION_COOKIE_NAME = 'collab_session';
export const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days
export const SESSION_TTL_MS = SESSION_TTL_SECONDS * 1000;

export function extractAuthToken(c: Context<AppContextEnv>): string | null {
  const authHeader = c.req.header('Authorization');
  if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) return bearer;
  }

  const cookieToken = getCookie(c, SESSION_COOKIE_NAME);
  if (cookieToken && cookieToken.trim()) {
    return cookieToken.trim();
  }

  const queryToken = c.req.query('token');
  if (queryToken && queryToken.trim()) {
    return queryToken.trim();
  }

  return null;
}

export function setSessionCookie(c: Context<AppContextEnv>, token: string): void {
  const isHttps = c.req.url.startsWith('https://');
  setCookie(c, SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    path: '/',
    sameSite: 'Lax',
    secure: isHttps,
    maxAge: SESSION_TTL_SECONDS,
  });
}

export function clearSessionCookie(c: Context<AppContextEnv>): void {
  deleteCookie(c, SESSION_COOKIE_NAME, {
    path: '/',
  });
}

interface SessionUserRow extends UserRow {
  session_id: string;
  session_expires_at: number;
  session_last_seen_at: number | null;
}

export async function resolveSessionUser(
  db: D1Database,
  token: string,
): Promise<{ user: UserPublic; sessionId: string } | null> {
  const tokenHash = await sha256Hex(token);
  const now = Date.now();

  const row = await db
    .prepare(
      `SELECT u.*, s.id AS session_id, s.expires_at AS session_expires_at, s.last_seen_at AS session_last_seen_at
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`,
    )
    .bind(tokenHash)
    .first<SessionUserRow>();

  if (!row) return null;

  if (row.session_expires_at <= now) {
    await db.prepare('DELETE FROM sessions WHERE id = ?').bind(row.session_id).run();
    return null;
  }

  if (row.is_suspended) {
    await db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(row.id).run();
    return null;
  }

  // Update last_seen_at at most once per minute to keep D1 writes minimal
  const lastSeen = (row as SessionUserRow & { session_last_seen_at?: number | null }).session_last_seen_at ?? 0;
  if (now - lastSeen > 60_000) {
    db.prepare('UPDATE sessions SET last_seen_at = ? WHERE id = ?')
      .bind(now, row.session_id)
      .run()
      .catch(() => {});
  }

  return {
    user: mapUserPublic(row),
    sessionId: row.session_id,
  };
}

export const optionalAuth: MiddlewareHandler<AppContextEnv> = async (c, next) => {
  const token = extractAuthToken(c);
  if (token) {
    const resolved = await resolveSessionUser(c.env.DB, token);
    if (resolved) {
      c.set('user', resolved.user);
      c.set('sessionId', resolved.sessionId);
      c.set('sessionToken', token);
      await next();
      return;
    }
  }
  c.set('user', null);
  c.set('sessionId', null);
  c.set('sessionToken', null);
  await next();
};

export const requireAuth: MiddlewareHandler<AppContextEnv> = async (c, next) => {
  const token = extractAuthToken(c);
  if (!token) {
    throw new HTTPException(401, { message: 'Authentication required' });
  }
  const resolved = await resolveSessionUser(c.env.DB, token);
  if (!resolved) {
    throw new HTTPException(401, { message: 'Session expired or invalid' });
  }
  if (resolved.user.isSuspended) {
    throw new HTTPException(403, { message: 'Account has been suspended' });
  }
  if (!resolved.user.isGuest && !resolved.user.emailVerified) {
    throw new HTTPException(403, { message: 'Please verify your email address before continuing' });
  }
  c.set('user', resolved.user);
  c.set('sessionId', resolved.sessionId);
  c.set('sessionToken', token);
  await next();
};

export const requireAdmin: MiddlewareHandler<AppContextEnv> = async (c, next) => {
  const token = extractAuthToken(c);
  if (!token) {
    throw new HTTPException(401, { message: 'Authentication required' });
  }
  const resolved = await resolveSessionUser(c.env.DB, token);
  if (!resolved) {
    throw new HTTPException(401, { message: 'Session expired or invalid' });
  }
  if (resolved.user.isSuspended) {
    throw new HTTPException(403, { message: 'Account has been suspended' });
  }
  if (!resolved.user.isGuest && !resolved.user.emailVerified) {
    throw new HTTPException(403, { message: 'Please verify your email address before continuing' });
  }
  if (resolved.user.systemRole !== 'admin') {
    throw new HTTPException(403, { message: 'Administrator access required' });
  }
  c.set('user', resolved.user);
  c.set('sessionId', resolved.sessionId);
  c.set('sessionToken', token);
  await next();
};
