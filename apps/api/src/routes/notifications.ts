import { Hono } from 'hono';
import type { AppContextEnv } from '../env';
import { mapNotification, type NotificationRow } from '../lib/db';
import { requireAuth } from '../middleware/auth';

export const notificationRoutes = new Hono<AppContextEnv>();

notificationRoutes.use('*', requireAuth);

notificationRoutes.get('/', async (c) => {
  const user = c.get('user')!;
  const { results } = await c.env.DB.prepare(
    `SELECT * FROM notifications
     WHERE user_id = ?
     ORDER BY created_at DESC
     LIMIT 40`,
  )
    .bind(user.id)
    .all<NotificationRow>();

  const list = (results ?? []).map(mapNotification);
  const unreadCount = list.filter((n) => !n.isRead).length;

  return c.json({ notifications: list, unreadCount });
});

notificationRoutes.patch('/:id/read', async (c) => {
  const user = c.get('user')!;
  const id = c.req.param('id');

  await c.env.DB.prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?')
    .bind(id, user.id)
    .run();

  return c.json({ ok: true });
});

notificationRoutes.post('/read-all', async (c) => {
  const user = c.get('user')!;
  await c.env.DB.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ? AND is_read = 0')
    .bind(user.id)
    .run();
  return c.json({ ok: true });
});
