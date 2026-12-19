import { Hono } from 'hono';
import {
  canManagePermissions,
  canShareDocument,
  InvitePermissionRequestSchema,
  isOwner,
  TransferOwnershipRequestSchema,
  UpdatePermissionRequestSchema,
  UpdateShareLinkRequestSchema,
} from '@collabstudio/shared';
import type { AppContextEnv } from '../env';
import { generateId, generateShareToken } from '../lib/crypto';
import {
  broadcastRoomEvent,
  getDocumentCollaborators,
  logActivity,
  mapDocument,
  resolveDocumentAccess,
  type DocumentRow,
  type UserRow,
} from '../lib/db';
import { parseJsonBody } from '../lib/validation';
import { optionalAuth, requireAuth } from '../middleware/auth';

export const permissionRoutes = new Hono<AppContextEnv>();

permissionRoutes.get('/:id/permissions', requireAuth, async (c) => {
  const user = c.get('user')!;
  const documentId = c.req.param('id');

  const access = await resolveDocumentAccess(c.env.DB, documentId, user.id, {
    includeDeleted: false,
  });
  if (!access) {
    return c.json({ error: 'Document not found or access denied' }, 404);
  }

  const collaborators = await getDocumentCollaborators(c.env.DB, documentId);
  return c.json({
    permissions: collaborators,
    collaborators,
    shareMode: access.document.share_mode,
    shareToken: isOwner(access.role) ? access.document.share_token : null,
  });
});

permissionRoutes.post('/:id/permissions', requireAuth, async (c) => {
  const user = c.get('user')!;
  const documentId = c.req.param('id');
  const parsed = await parseJsonBody(c, InvitePermissionRequestSchema);
  if ('response' in parsed) return parsed.response;

  const access = await resolveDocumentAccess(c.env.DB, documentId, user.id, {
    includeDeleted: false,
  });
  if (!access) {
    return c.json({ error: 'Document not found or access denied' }, 404);
  }
  if (!canManagePermissions(access.role)) {
    return c.json({ error: 'You do not have permission to invite collaborators' }, 403);
  }

  const { emailOrUsername, role } = parsed.data;
  const targetUser = await c.env.DB.prepare(
    'SELECT * FROM users WHERE email = ? COLLATE NOCASE OR username = ? COLLATE NOCASE LIMIT 1',
  )
    .bind(emailOrUsername, emailOrUsername)
    .first<UserRow>();

  if (!targetUser) {
    return c.json({ error: 'No user found with that email or username' }, 404);
  }

  if (targetUser.id === access.document.owner_id) {
    return c.json({ error: 'The document owner already has full access' }, 400);
  }

  const existingPerm = await c.env.DB.prepare(
    'SELECT id, role FROM document_permissions WHERE document_id = ? AND user_id = ?',
  )
    .bind(documentId, targetUser.id)
    .first<{ id: string; role: string }>();

  // Only owner can change an existing collaborator's role
  if (existingPerm && !isOwner(access.role)) {
    return c.json({ error: 'Only the owner can modify an existing collaborator role' }, 403);
  }

  const now = Date.now();
  if (existingPerm) {
    await c.env.DB.prepare(
      'UPDATE document_permissions SET role = ?, invited_by = ?, updated_at = ? WHERE id = ?',
    )
      .bind(role, user.id, now, existingPerm.id)
      .run();
  } else {
    await c.env.DB.prepare(
      `INSERT INTO document_permissions (id, document_id, user_id, role, invited_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(generateId(), documentId, targetUser.id, role, user.id, now, now)
      .run();
  }

  await logActivity(c.env.DB, {
    userId: user.id,
    documentId,
    action: 'permission.granted',
    metadata: {
      targetUserId: targetUser.id,
      targetUsername: targetUser.username,
      role,
    },
  });

  await broadcastRoomEvent(c.env, documentId, {
    type: 'role_changed',
    userId: targetUser.id,
    role,
    timestamp: now,
  });

  const collaborators = await getDocumentCollaborators(c.env.DB, documentId);
  const created = collaborators.find((p) => p.userId === targetUser.id) ?? null;

  return c.json({ permission: created, collaborators }, existingPerm ? 200 : 201);
});

permissionRoutes.patch('/:id/permissions/:userId', requireAuth, async (c) => {
  const user = c.get('user')!;
  const documentId = c.req.param('id');
  const targetUserId = c.req.param('userId');
  const parsed = await parseJsonBody(c, UpdatePermissionRequestSchema);
  if ('response' in parsed) return parsed.response;

  const access = await resolveDocumentAccess(c.env.DB, documentId, user.id, {
    includeDeleted: false,
  });
  if (!access) {
    return c.json({ error: 'Document not found or access denied' }, 404);
  }
  if (!isOwner(access.role)) {
    return c.json({ error: 'Only the document owner can update collaborator roles' }, 403);
  }
  if (targetUserId === access.document.owner_id) {
    return c.json({ error: 'Use transfer-ownership to change the owner role' }, 400);
  }

  const existing = await c.env.DB.prepare(
    'SELECT id FROM document_permissions WHERE document_id = ? AND user_id = ?',
  )
    .bind(documentId, targetUserId)
    .first<{ id: string }>();

  if (!existing) {
    return c.json({ error: 'Collaborator permission not found' }, 404);
  }

  const now = Date.now();
  await c.env.DB.prepare(
    'UPDATE document_permissions SET role = ?, updated_at = ? WHERE id = ?',
  )
    .bind(parsed.data.role, now, existing.id)
    .run();

  await logActivity(c.env.DB, {
    userId: user.id,
    documentId,
    action: 'permission.updated',
    metadata: { targetUserId, role: parsed.data.role },
  });

  await broadcastRoomEvent(c.env, documentId, {
    type: 'role_changed',
    userId: targetUserId,
    role: parsed.data.role,
    timestamp: now,
  });

  const collaborators = await getDocumentCollaborators(c.env.DB, documentId);
  const updated = collaborators.find((p) => p.userId === targetUserId) ?? null;
  return c.json({ permission: updated, collaborators });
});

permissionRoutes.delete('/:id/permissions/:userId', requireAuth, async (c) => {
  const user = c.get('user')!;
  const documentId = c.req.param('id');
  const targetUserId = c.req.param('userId');

  const access = await resolveDocumentAccess(c.env.DB, documentId, user.id, {
    includeDeleted: false,
  });
  if (!access) {
    return c.json({ error: 'Document not found or access denied' }, 404);
  }

  if (targetUserId === access.document.owner_id) {
    return c.json({ error: 'Cannot remove the document owner' }, 400);
  }

  const isSelfRemove = targetUserId === user.id;
  if (!isOwner(access.role) && !isSelfRemove) {
    return c.json({ error: 'Only the document owner can remove collaborators' }, 403);
  }

  await c.env.DB.prepare(
    'DELETE FROM document_permissions WHERE document_id = ? AND user_id = ?',
  )
    .bind(documentId, targetUserId)
    .run();

  const now = Date.now();
  await logActivity(c.env.DB, {
    userId: user.id,
    documentId,
    action: isSelfRemove ? 'permission.left' : 'permission.revoked',
    metadata: { targetUserId },
  });

  await broadcastRoomEvent(c.env, documentId, {
    type: 'role_changed',
    userId: targetUserId,
    role: null,
    timestamp: now,
  });

  const collaborators = await getDocumentCollaborators(c.env.DB, documentId);
  return c.json({ ok: true, collaborators });
});

permissionRoutes.post('/:id/transfer-ownership', requireAuth, async (c) => {
  const user = c.get('user')!;
  const documentId = c.req.param('id');
  const parsed = await parseJsonBody(c, TransferOwnershipRequestSchema);
  if ('response' in parsed) return parsed.response;

  const access = await resolveDocumentAccess(c.env.DB, documentId, user.id, {
    includeDeleted: false,
  });
  if (!access) {
    return c.json({ error: 'Document not found or access denied' }, 404);
  }
  if (!isOwner(access.role)) {
    return c.json({ error: 'Only the document owner can transfer ownership' }, 403);
  }

  const { targetUserId } = parsed.data;
  if (targetUserId === user.id) {
    return c.json({ error: 'You are already the owner of this document' }, 400);
  }

  const targetUser = await c.env.DB.prepare('SELECT id, username FROM users WHERE id = ?')
    .bind(targetUserId)
    .first<{ id: string; username: string }>();
  if (!targetUser) {
    return c.json({ error: 'Target user not found' }, 404);
  }

  const now = Date.now();
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE documents SET owner_id = ?, folder_id = NULL, updated_at = ? WHERE id = ?').bind(
      targetUserId,
      now,
      documentId,
    ),
    c.env.DB.prepare(
      `INSERT INTO document_permissions (id, document_id, user_id, role, invited_by, created_at, updated_at)
       VALUES (?, ?, ?, 'owner', ?, ?, ?)
       ON CONFLICT(document_id, user_id) DO UPDATE SET role = 'owner', updated_at = excluded.updated_at`,
    ).bind(generateId(), documentId, targetUserId, user.id, now, now),
    c.env.DB.prepare(
      `INSERT INTO document_permissions (id, document_id, user_id, role, invited_by, created_at, updated_at)
       VALUES (?, ?, ?, 'editor', ?, ?, ?)
       ON CONFLICT(document_id, user_id) DO UPDATE SET role = 'editor', updated_at = excluded.updated_at`,
    ).bind(generateId(), documentId, user.id, targetUserId, now, now),
  ]);

  await logActivity(c.env.DB, {
    userId: user.id,
    documentId,
    action: 'document.ownership_transferred',
    metadata: { targetUserId, targetUsername: targetUser.username },
  });

  await broadcastRoomEvent(c.env, documentId, {
    type: 'role_changed',
    userId: targetUserId,
    role: 'owner',
    timestamp: now,
  });
  await broadcastRoomEvent(c.env, documentId, {
    type: 'role_changed',
    userId: user.id,
    role: 'editor',
    timestamp: now,
  });

  const collaborators = await getDocumentCollaborators(c.env.DB, documentId);
  return c.json({ ok: true, newOwnerId: targetUserId, collaborators });
});

permissionRoutes.patch('/:id/share-link', requireAuth, async (c) => {
  const user = c.get('user')!;
  const documentId = c.req.param('id');
  const parsed = await parseJsonBody(c, UpdateShareLinkRequestSchema);
  if ('response' in parsed) return parsed.response;

  const access = await resolveDocumentAccess(c.env.DB, documentId, user.id, {
    includeDeleted: false,
  });
  if (!access) {
    return c.json({ error: 'Document not found or access denied' }, 404);
  }
  if (!canShareDocument(access.role)) {
    return c.json({ error: 'Only the document owner can manage share links' }, 403);
  }

  const { shareMode, regenerate } = parsed.data;
  let nextToken = access.document.share_token;

  if (shareMode !== 'off' && (!nextToken || regenerate)) {
    nextToken = generateShareToken();
  } else if (regenerate) {
    nextToken = generateShareToken();
  }

  const now = Date.now();
  await c.env.DB.prepare(
    'UPDATE documents SET share_mode = ?, share_token = ?, updated_at = ? WHERE id = ?',
  )
    .bind(shareMode, nextToken, now, documentId)
    .run();

  await logActivity(c.env.DB, {
    userId: user.id,
    documentId,
    action: 'document.share_link_updated',
    metadata: { shareMode, regenerated: Boolean(regenerate) },
  });

  const updated = await resolveDocumentAccess(c.env.DB, documentId, user.id);
  return c.json({
    shareMode,
    shareToken: nextToken,
    document: mapDocument(updated!.document, { role: 'owner' }),
  });
});

// ---------------------------------------------------------------------------
// Public Share Token Resolver (/api/share/:token)
// ---------------------------------------------------------------------------

export const shareRoutes = new Hono<AppContextEnv>();

shareRoutes.get('/:token', optionalAuth, async (c) => {
  const token = c.req.param('token').trim();
  if (!token) {
    return c.json({ error: 'Share token is required' }, 400);
  }

  const row = await c.env.DB.prepare(
    `SELECT d.*,
            u.username AS owner_username,
            u.email AS owner_email,
            u.display_name AS owner_display_name,
            u.avatar_color AS owner_avatar_color
     FROM documents d
     JOIN users u ON u.id = d.owner_id
     WHERE d.share_token = ? AND d.deleted_at IS NULL AND d.share_mode != 'off'
     LIMIT 1`,
  )
    .bind(token)
    .first<DocumentRow>();

  if (!row) {
    return c.json({ error: 'This share link is invalid or has been disabled' }, 404);
  }

  const user = c.get('user');
  const access = await resolveDocumentAccess(c.env.DB, row.id, user?.id ?? null, {
    shareToken: token,
    includeDeleted: false,
  });

  const shareRole = row.share_mode === 'editor' ? 'editor' : 'viewer';
  const effectiveRole = access?.role ?? shareRole;
  const owner = {
    id: row.owner_id,
    username: row.owner_username ?? '',
    email: row.owner_email ?? '',
    displayName: row.owner_display_name ?? 'Owner',
    avatarColor: row.owner_avatar_color ?? '#1D4ED8',
  };

  return c.json({
    documentId: row.id,
    title: row.title,
    type: row.type,
    shareMode: row.share_mode,
    effectiveRole,
    owner,
    updatedAt: row.updated_at,
    role: effectiveRole,
    shareToken: token,
    requiresAuth: !user,
    document: mapDocument(row, { role: effectiveRole, includeShareToken: true }),
  });
});
