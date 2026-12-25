import { Hono } from 'hono';
import type { AppContextEnv } from '../env';
import {
  mapActivityLog,
  mapUserSummary,
  type ActivityJoinedRow,
} from '../lib/db';
import { requireAuth } from '../middleware/auth';

export const userRoutes = new Hono<AppContextEnv>();

userRoutes.use('*', requireAuth);

userRoutes.get('/search', async (c) => {
  const q = (c.req.query('q') ?? '').trim();
  const me = c.get('user')!;

  if (q.length < 1) {
    return c.json({ users: [] });
  }

  const escaped = q.replace(/[\\%_]/g, '\\$&');
  const pattern = `%${escaped}%`;
  const { results } = await c.env.DB.prepare(
    `SELECT id, username, email, display_name, avatar_color
     FROM users
     WHERE (email LIKE ? ESCAPE '\\' COLLATE NOCASE
        OR username LIKE ? ESCAPE '\\' COLLATE NOCASE
        OR display_name LIKE ? ESCAPE '\\' COLLATE NOCASE)
       AND id != ?
       AND is_guest = 0
     ORDER BY display_name ASC
     LIMIT 15`,
  )
    .bind(pattern, pattern, pattern, me.id)
    .all<{
      id: string;
      username: string;
      email: string;
      display_name: string;
      avatar_color: string;
    }>();

  return c.json({
    users: (results ?? []).map(mapUserSummary),
  });
});

userRoutes.get('/me/activity', async (c) => {
  const user = c.get('user')!;
  const { results } = await c.env.DB.prepare(
    `SELECT a.id, a.user_id, a.document_id, a.action, a.metadata_json, a.created_at,
            d.title AS document_title,
            d.type AS document_type
     FROM activity_logs a
     LEFT JOIN documents d ON d.id = a.document_id
     WHERE a.user_id = ?
     ORDER BY a.created_at DESC
     LIMIT 50`,
  )
    .bind(user.id)
    .all<ActivityJoinedRow>();

  return c.json({
    activities: (results ?? []).map(mapActivityLog),
  });
});
