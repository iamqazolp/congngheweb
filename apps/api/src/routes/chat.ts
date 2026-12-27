import { Hono } from 'hono';
import { canComment, CreateChatMessageRequestSchema } from '@collabstudio/shared';
import type { AppContextEnv } from '../env';
import { generateId } from '../lib/crypto';
import {
  broadcastRoomEvent,
  mapChatMessage,
  notifyMentionedUsers,
  resolveDocumentAccess,
  type ChatJoinedRow,
} from '../lib/db';
import { readShareCredentials } from '../lib/share';
import { parseJsonBody } from '../lib/validation';
import { optionalAuth, requireAuth } from '../middleware/auth';

export const chatRoutes = new Hono<AppContextEnv>();

chatRoutes.get('/:id/chat', optionalAuth, async (c) => {
  const user = c.get('user');
  const documentId = c.req.param('id');
  const share = readShareCredentials(c, documentId);
  const { shareToken } = share;

  const access = await resolveDocumentAccess(c.env.DB, documentId, user?.id ?? null, {
    ...share,
    includeDeleted: false,
  });
  if (!access) {
    if (!user && !shareToken) {
      return c.json({ error: 'Authentication required' }, 401);
    }
    return c.json({ error: 'Document not found or access denied' }, 404);
  }

  const { results } = await c.env.DB.prepare(
    `SELECT m.id, m.document_id, m.user_id, m.content, m.created_at,
            u.username AS user_username,
            u.email AS user_email,
            u.display_name AS user_display_name,
            u.avatar_color AS user_avatar_color
     FROM chat_messages m
     JOIN users u ON u.id = m.user_id
     WHERE m.document_id = ?
     ORDER BY m.created_at ASC
     LIMIT 200`,
  )
    .bind(documentId)
    .all<ChatJoinedRow>();

  return c.json({
    messages: (results ?? []).map(mapChatMessage),
  });
});

chatRoutes.post('/:id/chat', requireAuth, async (c) => {
  const user = c.get('user')!;
  const documentId = c.req.param('id');
  const share = readShareCredentials(c, documentId);

  const parsed = await parseJsonBody(c, CreateChatMessageRequestSchema);
  if ('response' in parsed) return parsed.response;

  const access = await resolveDocumentAccess(c.env.DB, documentId, user.id, {
    ...share,
    includeDeleted: false,
  });
  if (!access) {
    return c.json({ error: 'Document not found or access denied' }, 404);
  }
  if (!canComment(access.role)) {
    return c.json({ error: 'Viewers cannot post chat messages' }, 403);
  }

  const id = generateId();
  const now = Date.now();
  await c.env.DB.prepare(
    `INSERT INTO chat_messages (id, document_id, user_id, content, created_at)
     VALUES (?, ?, ?, ?, ?)`,
  )
    .bind(id, documentId, user.id, parsed.data.content, now)
    .run();

  const message = mapChatMessage({
    id,
    document_id: documentId,
    user_id: user.id,
    content: parsed.data.content,
    created_at: now,
    user_username: user.username,
    user_email: user.email,
    user_display_name: user.displayName,
    user_avatar_color: user.avatarColor,
  });

  await broadcastRoomEvent(c.env, documentId, {
    type: 'chat_message',
    message,
  });

  await notifyMentionedUsers(c.env.DB, {
    text: parsed.data.content,
    senderId: user.id,
    senderName: user.displayName,
    documentId,
    documentTitle: access.document.title,
    context: 'chat',
  });

  return c.json({ message }, 201);
});
