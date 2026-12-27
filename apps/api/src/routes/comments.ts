import { Hono } from 'hono';
import {
  canComment,
  CreateCommentRequestSchema,
  isOwner,
  ResolveCommentRequestSchema,
} from '@collabstudio/shared';
import type { AppContextEnv } from '../env';
import { generateId } from '../lib/crypto';
import {
  broadcastRoomEvent,
  createNotification,
  mapComment,
  notifyMentionedUsers,
  resolveDocumentAccess,
  type CommentJoinedRow,
} from '../lib/db';
import { readShareCredentials } from '../lib/share';
import { parseJsonBody } from '../lib/validation';
import { optionalAuth, requireAuth } from '../middleware/auth';

export const commentRoutes = new Hono<AppContextEnv>();

commentRoutes.get('/:id/comments', optionalAuth, async (c) => {
  const user = c.get('user');
  const documentId = c.req.param('id');
  const share = readShareCredentials(c, documentId);
  const { shareToken } = share;

  const access = await resolveDocumentAccess(c.env.DB, documentId, user?.id ?? null, {
    ...share,
    includeDeleted: false,
  });
  if (!access) {
    if (!user && !shareToken) return c.json({ error: 'Authentication required' }, 401);
    return c.json({ error: 'Document not found or access denied' }, 404);
  }

  const { results } = await c.env.DB.prepare(
    `SELECT cm.*,
            u.username AS user_username,
            u.email AS user_email,
            u.display_name AS user_display_name,
            u.avatar_color AS user_avatar_color
     FROM document_comments cm
     JOIN users u ON u.id = cm.user_id
     WHERE cm.document_id = ?
     ORDER BY cm.created_at ASC
     LIMIT 300`,
  )
    .bind(documentId)
    .all<CommentJoinedRow>();

  return c.json({
    comments: (results ?? []).map(mapComment),
  });
});

commentRoutes.post('/:id/comments', requireAuth, async (c) => {
  const user = c.get('user')!;
  const documentId = c.req.param('id');
  const share = readShareCredentials(c, documentId);

  const parsed = await parseJsonBody(c, CreateCommentRequestSchema);
  if ('response' in parsed) return parsed.response;

  const access = await resolveDocumentAccess(c.env.DB, documentId, user.id, {
    ...share,
    includeDeleted: false,
  });
  if (!access) {
    return c.json({ error: 'Document not found or access denied' }, 404);
  }
  if (!canComment(access.role)) {
    return c.json({ error: 'Viewers cannot add comments' }, 403);
  }

  const { content, parentId, anchorLabel, anchorRef } = parsed.data;
  if (parentId) {
    const parent = await c.env.DB.prepare(
      'SELECT id, user_id FROM document_comments WHERE id = ? AND document_id = ?',
    )
      .bind(parentId, documentId)
      .first<{ id: string; user_id: string }>();
    if (!parent) {
      return c.json({ error: 'Parent comment not found' }, 404);
    }
    if (parent.user_id !== user.id) {
      await createNotification(c.env.DB, {
        userId: parent.user_id,
        type: 'comment.reply',
        title: `${user.displayName} replied to your comment`,
        body: content.slice(0, 140),
        linkUrl: `/doc/${encodeURIComponent(documentId)}`,
      });
    }
  } else if (access.document.owner_id !== user.id) {
    await createNotification(c.env.DB, {
      userId: access.document.owner_id,
      type: 'comment.new',
      title: `${user.displayName} commented on "${access.document.title}"`,
      body: content.slice(0, 140),
      linkUrl: `/doc/${encodeURIComponent(documentId)}`,
    });
  }

  const id = generateId();
  const now = Date.now();
  await c.env.DB.prepare(
    `INSERT INTO document_comments (id, document_id, user_id, parent_id, anchor_label, anchor_ref, content, resolved_at, resolved_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?)`,
  )
    .bind(
      id,
      documentId,
      user.id,
      parentId ?? null,
      anchorLabel ?? null,
      anchorRef ?? null,
      content,
      now,
      now,
    )
    .run();

  await notifyMentionedUsers(c.env.DB, {
    text: content,
    senderId: user.id,
    senderName: user.displayName,
    documentId,
    documentTitle: access.document.title,
    context: 'comment',
  });

  const comment = mapComment({
    id,
    document_id: documentId,
    user_id: user.id,
    parent_id: parentId ?? null,
    anchor_label: anchorLabel ?? null,
    anchor_ref: anchorRef ?? null,
    content,
    resolved_at: null,
    resolved_by: null,
    created_at: now,
    updated_at: now,
    user_username: user.username,
    user_email: user.email,
    user_display_name: user.displayName,
    user_avatar_color: user.avatarColor,
  });

  await broadcastRoomEvent(c.env, documentId, {
    type: 'comment_updated',
    documentId,
    commentId: id,
    action: 'created',
    timestamp: now,
  });

  return c.json({ comment }, 201);
});

commentRoutes.patch('/:id/comments/:commentId/resolve', requireAuth, async (c) => {
  const user = c.get('user')!;
  const documentId = c.req.param('id');
  const commentId = c.req.param('commentId');
  const share = readShareCredentials(c, documentId);

  const parsed = await parseJsonBody(c, ResolveCommentRequestSchema);
  if ('response' in parsed) return parsed.response;

  const access = await resolveDocumentAccess(c.env.DB, documentId, user.id, {
    ...share,
    includeDeleted: false,
  });
  if (!access) {
    return c.json({ error: 'Document not found or access denied' }, 404);
  }
  if (!canComment(access.role)) {
    return c.json({ error: 'Viewers cannot resolve comments' }, 403);
  }

  const now = Date.now();
  const resolvedAt = parsed.data.resolved ? now : null;
  const resolvedBy = parsed.data.resolved ? user.id : null;

  const result = await c.env.DB.prepare(
    'UPDATE document_comments SET resolved_at = ?, resolved_by = ?, updated_at = ? WHERE id = ? AND document_id = ?',
  )
    .bind(resolvedAt, resolvedBy, now, commentId, documentId)
    .run();

  if ((result.meta?.changes ?? 0) === 0) {
    return c.json({ error: 'Comment not found' }, 404);
  }

  await broadcastRoomEvent(c.env, documentId, {
    type: 'comment_updated',
    documentId,
    commentId,
    action: parsed.data.resolved ? 'resolved' : 'reopened',
    timestamp: now,
  });

  return c.json({ ok: true, resolvedAt, resolvedBy });
});

commentRoutes.delete('/:id/comments/:commentId', requireAuth, async (c) => {
  const user = c.get('user')!;
  const documentId = c.req.param('id');
  const commentId = c.req.param('commentId');

  const access = await resolveDocumentAccess(c.env.DB, documentId, user.id, {
    includeDeleted: false,
  });
  if (!access) {
    return c.json({ error: 'Document not found or access denied' }, 404);
  }

  const existing = await c.env.DB.prepare(
    'SELECT id, user_id FROM document_comments WHERE id = ? AND document_id = ?',
  )
    .bind(commentId, documentId)
    .first<{ id: string; user_id: string }>();

  if (!existing) {
    return c.json({ error: 'Comment not found' }, 404);
  }
  if (existing.user_id !== user.id && !isOwner(access.role)) {
    return c.json({ error: 'Only the comment author or document owner can delete it' }, 403);
  }

  await c.env.DB.prepare('DELETE FROM document_comments WHERE id = ?').bind(commentId).run();

  await broadcastRoomEvent(c.env, documentId, {
    type: 'comment_updated',
    documentId,
    commentId,
    action: 'deleted',
    timestamp: Date.now(),
  });

  return c.json({ ok: true });
});
