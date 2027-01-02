import { Hono } from 'hono';
import {
  AdminUpdateUserRequestSchema,
  type AdminAuditLogRecord,
  type AdminDocumentRecord,
  type AdminOrgRecord,
  type AdminOverviewResponse,
  type AdminUserRecord,
  type AuthProvider,
  type DocumentType,
  type ShareMode,
  type SystemRole,
} from '@collabstudio/shared';
import type { AppContextEnv } from '../env';
import { deleteDocumentsWithContent, logActivity } from '../lib/db';
import { isGoogleOAuthConfigured, isMailConfigured } from '../lib/mailer';
import { parseJsonBody } from '../lib/validation';
import { requireAdmin } from '../middleware/auth';

export const adminRoutes = new Hono<AppContextEnv>();

adminRoutes.use('*', requireAdmin);

adminRoutes.get('/overview', async (c) => {
  const now = Date.now();
  const results = await c.env.DB.batch([
    c.env.DB.prepare('SELECT COUNT(*) AS count FROM users'),
    c.env.DB.prepare('SELECT COUNT(*) AS count FROM users WHERE is_guest = 0'),
    c.env.DB.prepare('SELECT COUNT(*) AS count FROM users WHERE is_guest = 1'),
    c.env.DB.prepare("SELECT COUNT(*) AS count FROM users WHERE system_role = 'admin'"),
    c.env.DB.prepare('SELECT COUNT(*) AS count FROM users WHERE email_verified = 1 AND is_guest = 0'),
    c.env.DB.prepare('SELECT COUNT(*) AS count FROM users WHERE is_suspended = 1'),
    c.env.DB.prepare('SELECT COUNT(*) AS count FROM organizations'),
    c.env.DB.prepare('SELECT COUNT(*) AS count FROM documents WHERE deleted_at IS NULL'),
    c.env.DB.prepare("SELECT COUNT(*) AS count FROM documents WHERE type = 'doc' AND deleted_at IS NULL"),
    c.env.DB.prepare("SELECT COUNT(*) AS count FROM documents WHERE type = 'pptx' AND deleted_at IS NULL"),
    c.env.DB.prepare("SELECT COUNT(*) AS count FROM documents WHERE type = 'whiteboard' AND deleted_at IS NULL"),
    c.env.DB.prepare("SELECT COUNT(*) AS count FROM documents WHERE share_mode != 'off' AND deleted_at IS NULL"),
    c.env.DB.prepare('SELECT COUNT(*) AS count FROM documents WHERE deleted_at IS NOT NULL'),
    c.env.DB.prepare('SELECT COUNT(*) AS count FROM sessions WHERE expires_at > ?').bind(now),
    c.env.DB.prepare('SELECT COUNT(*) AS count FROM document_comments'),
    c.env.DB.prepare('SELECT COUNT(*) AS count FROM document_snapshots'),
  ]);

  const countAt = (idx: number): number =>
    Number(((results[idx]?.results?.[0] as { count?: number } | undefined)?.count) ?? 0);

  const payload: AdminOverviewResponse = {
    stats: {
      usersTotal: countAt(0),
      usersRegistered: countAt(1),
      usersGuests: countAt(2),
      usersAdmins: countAt(3),
      usersVerified: countAt(4),
      usersSuspended: countAt(5),
      orgsTotal: countAt(6),
      documentsTotal: countAt(7),
      documentsDoc: countAt(8),
      documentsPptx: countAt(9),
      documentsWhiteboard: countAt(10),
      documentsSharedPublic: countAt(11),
      documentsTrashed: countAt(12),
      activeSessions: countAt(13),
      commentsTotal: countAt(14),
      snapshotsTotal: countAt(15),
    },
    services: {
      database: 'ok',
      durableObjects: 'ok',
      r2MediaBound: Boolean(c.env.MEDIA),
      googleOAuthConfigured: isGoogleOAuthConfigured(c.env),
      mailerConfigured: isMailConfigured(c.env),
    },
    timestamp: now,
  };

  return c.json(payload);
});

adminRoutes.get('/users', async (c) => {
  const q = (c.req.query('q') ?? '').trim();
  const filter = (c.req.query('filter') ?? 'all').trim();
  const now = Date.now();

  const where: string[] = [];
  const params: (string | number)[] = [now];

  if (filter === 'admin') where.push("u.system_role = 'admin'");
  else if (filter === 'guest') where.push('u.is_guest = 1');
  else if (filter === 'unverified') where.push('u.email_verified = 0 AND u.is_guest = 0');
  else if (filter === 'suspended') where.push('u.is_suspended = 1');

  if (q.length > 0) {
    const escaped = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
    where.push(
      "(u.email LIKE ? ESCAPE '\\' COLLATE NOCASE OR u.username LIKE ? ESCAPE '\\' COLLATE NOCASE OR u.display_name LIKE ? ESCAPE '\\' COLLATE NOCASE)",
    );
    params.push(escaped, escaped, escaped);
  }

  const whereClause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const { results } = await c.env.DB.prepare(
    `SELECT u.id, u.email, u.username, u.display_name, u.avatar_color, u.bio,
            u.email_verified, u.is_guest, u.auth_provider, u.system_role, u.is_suspended,
            u.created_at, u.updated_at,
            (SELECT COUNT(*) FROM documents d WHERE d.owner_id = u.id AND d.deleted_at IS NULL) AS owned_docs_count,
            (SELECT COUNT(*) FROM sessions s WHERE s.user_id = u.id AND s.expires_at > ?) AS active_sessions_count,
            (SELECT COUNT(*) FROM organization_members om WHERE om.user_id = u.id) AS org_count
     FROM users u
     ${whereClause}
     ORDER BY u.created_at DESC
     LIMIT 200`,
  )
    .bind(...params)
    .all<{
      id: string;
      email: string;
      username: string;
      display_name: string;
      avatar_color: string;
      bio: string;
      email_verified: number;
      is_guest: number;
      auth_provider: AuthProvider;
      system_role: SystemRole;
      is_suspended: number;
      created_at: number;
      updated_at: number;
      owned_docs_count: number;
      active_sessions_count: number;
      org_count: number;
    }>();

  const users: AdminUserRecord[] = (results ?? []).map((row) => ({
    id: row.id,
    email: row.email,
    username: row.username,
    displayName: row.display_name,
    avatarColor: row.avatar_color,
    bio: row.bio ?? '',
    emailVerified: Boolean(row.email_verified),
    isGuest: Boolean(row.is_guest),
    authProvider: row.auth_provider ?? 'local',
    systemRole: row.system_role ?? 'user',
    isSuspended: Boolean(row.is_suspended),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ownedDocumentsCount: Number(row.owned_docs_count ?? 0),
    activeSessionsCount: Number(row.active_sessions_count ?? 0),
    orgCount: Number(row.org_count ?? 0),
  }));

  return c.json({ users });
});

adminRoutes.patch('/users/:userId', async (c) => {
  const admin = c.get('user')!;
  const targetId = c.req.param('userId');
  const parsed = await parseJsonBody(c, AdminUpdateUserRequestSchema);
  if ('response' in parsed) return parsed.response;

  const target = await c.env.DB.prepare(
    'SELECT id, email, username, system_role, is_guest, is_suspended FROM users WHERE id = ? LIMIT 1',
  )
    .bind(targetId)
    .first<{
      id: string;
      email: string;
      username: string;
      system_role: SystemRole;
      is_guest: number;
      is_suspended: number;
    }>();

  if (!target) {
    return c.json({ error: 'User not found' }, 404);
  }

  if (targetId === admin.id) {
    if (parsed.data.isSuspended === true) {
      return c.json({ error: 'You cannot suspend your own administrator account' }, 400);
    }
    if (parsed.data.systemRole === 'user') {
      return c.json({ error: 'You cannot revoke your own administrator role' }, 400);
    }
  }

  if (parsed.data.systemRole === 'admin' && target.is_guest) {
    return c.json({ error: 'Guest accounts cannot be promoted to administrator' }, 400);
  }

  const updates: string[] = [];
  const params: (string | number)[] = [];
  const now = Date.now();

  if (parsed.data.systemRole !== undefined) {
    updates.push('system_role = ?');
    params.push(parsed.data.systemRole);
  }
  if (parsed.data.isSuspended !== undefined) {
    updates.push('is_suspended = ?');
    params.push(parsed.data.isSuspended ? 1 : 0);
  }
  if (parsed.data.emailVerified !== undefined) {
    updates.push('email_verified = ?');
    params.push(parsed.data.emailVerified ? 1 : 0);
  }

  updates.push('updated_at = ?');
  params.push(now, targetId);

  await c.env.DB.prepare(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`)
    .bind(...params)
    .run();

  if (parsed.data.isSuspended === true) {
    await c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(targetId).run();
  }

  await logActivity(c.env.DB, {
    userId: admin.id,
    action:
      parsed.data.isSuspended === true
        ? 'admin.user_suspended'
        : parsed.data.isSuspended === false
          ? 'admin.user_unsuspended'
          : parsed.data.systemRole !== undefined
            ? 'admin.user_role_updated'
            : 'admin.user_verified',
    metadata: {
      targetUserId: targetId,
      targetUsername: target.username,
      ...parsed.data,
    },
  });

  return c.json({ ok: true });
});

adminRoutes.post('/users/:userId/revoke-sessions', async (c) => {
  const admin = c.get('user')!;
  const targetId = c.req.param('userId');

  const res = await c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ?')
    .bind(targetId)
    .run();

  await logActivity(c.env.DB, {
    userId: admin.id,
    action: 'admin.sessions_revoked',
    metadata: { targetUserId: targetId, revokedCount: res.meta?.changes ?? 0 },
  });

  return c.json({ ok: true, revokedCount: res.meta?.changes ?? 0 });
});

adminRoutes.delete('/users/:userId', async (c) => {
  const admin = c.get('user')!;
  const targetId = c.req.param('userId');

  if (targetId === admin.id) {
    return c.json({ error: 'You cannot delete your own administrator account' }, 400);
  }

  const target = await c.env.DB.prepare('SELECT id, username, email FROM users WHERE id = ?')
    .bind(targetId)
    .first<{ id: string; username: string; email: string }>();

  if (!target) {
    return c.json({ error: 'User not found' }, 404);
  }

  await deleteDocumentsWithContent(c.env, { ownerId: targetId }, () =>
    c.env.DB.prepare('DELETE FROM users WHERE id = ?').bind(targetId).run(),
  );

  await logActivity(c.env.DB, {
    userId: admin.id,
    action: 'admin.user_deleted',
    metadata: { targetUserId: targetId, targetUsername: target.username, targetEmail: target.email },
  });

  return c.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Documents & Teams Moderation
// ---------------------------------------------------------------------------

adminRoutes.get('/documents', async (c) => {
  const q = (c.req.query('q') ?? '').trim();
  const type = (c.req.query('type') ?? 'all').trim();
  const shareOnly = c.req.query('shareOnly') === '1' || c.req.query('shareOnly') === 'true';

  const where: string[] = [];
  const params: (string | number)[] = [];

  if (type === 'doc' || type === 'pptx' || type === 'whiteboard') {
    where.push('d.type = ?');
    params.push(type);
  }
  if (shareOnly) {
    where.push("d.share_mode != 'off' AND d.deleted_at IS NULL");
  }
  if (q.length > 0) {
    const escaped = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
    where.push(
      "(d.title LIKE ? ESCAPE '\\' COLLATE NOCASE OR u.username LIKE ? ESCAPE '\\' COLLATE NOCASE OR u.display_name LIKE ? ESCAPE '\\' COLLATE NOCASE OR COALESCE(o.name, '') LIKE ? ESCAPE '\\' COLLATE NOCASE)",
    );
    params.push(escaped, escaped, escaped, escaped);
  }

  const whereClause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const { results } = await c.env.DB.prepare(
    `SELECT d.id, d.title, d.type, d.owner_id, d.org_id, d.share_mode,
            d.share_password_hash, d.share_expires_at, d.deleted_at,
            d.created_at, d.updated_at,
            u.display_name AS owner_name, u.username AS owner_username,
            o.name AS org_name,
            (SELECT COUNT(*) FROM document_permissions dp WHERE dp.document_id = d.id) AS collaborator_count,
            (SELECT COUNT(*) FROM document_comments dc WHERE dc.document_id = d.id) AS comment_count
     FROM documents d
     INNER JOIN users u ON u.id = d.owner_id
     LEFT JOIN organizations o ON o.id = d.org_id
     ${whereClause}
     ORDER BY d.updated_at DESC
     LIMIT 200`,
  )
    .bind(...params)
    .all<{
      id: string;
      title: string;
      type: DocumentType;
      owner_id: string;
      org_id: string | null;
      share_mode: ShareMode;
      share_password_hash: string | null;
      share_expires_at: number | null;
      deleted_at: number | null;
      created_at: number;
      updated_at: number;
      owner_name: string;
      owner_username: string;
      org_name: string | null;
      collaborator_count: number;
      comment_count: number;
    }>();

  const documents: AdminDocumentRecord[] = (results ?? []).map((row) => ({
    id: row.id,
    title: row.title,
    type: row.type,
    ownerId: row.owner_id,
    ownerName: row.owner_name,
    ownerUsername: row.owner_username,
    orgId: row.org_id ?? null,
    orgName: row.org_name ?? null,
    shareMode: row.share_mode,
    shareHasPassword: Boolean(row.share_password_hash),
    shareExpiresAt: row.share_expires_at ?? null,
    deletedAt: row.deleted_at ?? null,
    collaboratorCount: Number(row.collaborator_count ?? 0),
    commentCount: Number(row.comment_count ?? 0),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));

  return c.json({ documents });
});

adminRoutes.post('/documents/:docId/disable-share', async (c) => {
  const admin = c.get('user')!;
  const docId = c.req.param('docId');

  const doc = await c.env.DB.prepare('SELECT id, title, share_mode FROM documents WHERE id = ? LIMIT 1')
    .bind(docId)
    .first<{ id: string; title: string; share_mode: ShareMode }>();

  if (!doc) {
    return c.json({ error: 'Document not found' }, 404);
  }

  const now = Date.now();
  await c.env.DB.prepare(
    `UPDATE documents
     SET share_mode = 'off', share_token = NULL, share_expires_at = NULL,
         share_password_hash = NULL, share_password_salt = NULL, updated_at = ?
     WHERE id = ?`,
  )
    .bind(now, docId)
    .run();

  await logActivity(c.env.DB, {
    userId: admin.id,
    documentId: docId,
    action: 'admin.share_disabled',
    metadata: { title: doc.title, previousShareMode: doc.share_mode },
  });

  return c.json({ ok: true });
});

adminRoutes.delete('/documents/:docId', async (c) => {
  const admin = c.get('user')!;
  const docId = c.req.param('docId');

  const doc = await c.env.DB.prepare('SELECT id, title, type FROM documents WHERE id = ? LIMIT 1')
    .bind(docId)
    .first<{ id: string; title: string; type: DocumentType }>();

  if (!doc) {
    return c.json({ error: 'Document not found' }, 404);
  }

  await deleteDocumentsWithContent(c.env, { documentId: docId }, () =>
    c.env.DB.prepare('DELETE FROM documents WHERE id = ?').bind(docId).run(),
  );

  await logActivity(c.env.DB, {
    userId: admin.id,
    action: 'admin.document_deleted',
    metadata: { deletedDocId: docId, title: doc.title, type: doc.type },
  });

  return c.json({ ok: true });
});

adminRoutes.get('/orgs', async (c) => {
  const q = (c.req.query('q') ?? '').trim();
  const where: string[] = [];
  const params: string[] = [];

  if (q.length > 0) {
    const escaped = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
    where.push(
      "(o.name LIKE ? ESCAPE '\\' COLLATE NOCASE OR o.slug LIKE ? ESCAPE '\\' COLLATE NOCASE OR u.username LIKE ? ESCAPE '\\' COLLATE NOCASE)",
    );
    params.push(escaped, escaped, escaped);
  }

  const whereClause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const { results } = await c.env.DB.prepare(
    `SELECT o.id, o.name, o.slug, o.description, o.avatar_color, o.owner_id,
            o.created_at, o.updated_at,
            u.display_name AS owner_name, u.username AS owner_username,
            (SELECT COUNT(*) FROM organization_members om WHERE om.org_id = o.id) AS member_count,
            (SELECT COUNT(*) FROM documents d WHERE d.org_id = o.id AND d.deleted_at IS NULL) AS document_count
     FROM organizations o
     INNER JOIN users u ON u.id = o.owner_id
     ${whereClause}
     ORDER BY o.created_at DESC
     LIMIT 200`,
  )
    .bind(...params)
    .all<{
      id: string;
      name: string;
      slug: string;
      description: string;
      avatar_color: string;
      owner_id: string;
      created_at: number;
      updated_at: number;
      owner_name: string;
      owner_username: string;
      member_count: number;
      document_count: number;
    }>();

  const orgs: AdminOrgRecord[] = (results ?? []).map((row) => ({
    id: row.id,
    name: row.name,
    slug: row.slug,
    description: row.description ?? '',
    avatarColor: row.avatar_color,
    ownerId: row.owner_id,
    ownerName: row.owner_name,
    ownerUsername: row.owner_username,
    memberCount: Number(row.member_count ?? 0),
    documentCount: Number(row.document_count ?? 0),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));

  return c.json({ orgs });
});

adminRoutes.delete('/orgs/:orgId', async (c) => {
  const admin = c.get('user')!;
  const orgId = c.req.param('orgId');

  const org = await c.env.DB.prepare('SELECT id, name, slug FROM organizations WHERE id = ? LIMIT 1')
    .bind(orgId)
    .first<{ id: string; name: string; slug: string }>();

  if (!org) {
    return c.json({ error: 'Organization not found' }, 404);
  }

  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE documents SET org_id = NULL WHERE org_id = ?').bind(orgId),
    c.env.DB.prepare('UPDATE folders SET org_id = NULL WHERE org_id = ?').bind(orgId),
    c.env.DB.prepare('DELETE FROM organizations WHERE id = ?').bind(orgId),
  ]);

  await logActivity(c.env.DB, {
    userId: admin.id,
    action: 'admin.org_deleted',
    metadata: { orgId, name: org.name, slug: org.slug },
  });

  return c.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Global Audit Logs
// ---------------------------------------------------------------------------

adminRoutes.get('/audit-logs', async (c) => {
  const q = (c.req.query('q') ?? '').trim();
  const action = (c.req.query('action') ?? 'all').trim();

  const where: string[] = [];
  const params: string[] = [];

  if (action && action !== 'all') {
    const escapedPrefix = `${action.replace(/[\\%_]/g, '\\$&')}%`;
    where.push("a.action LIKE ? ESCAPE '\\'");
    params.push(escapedPrefix);
  }
  if (q.length > 0) {
    const escaped = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
    where.push(
      "(a.action LIKE ? ESCAPE '\\' COLLATE NOCASE OR u.username LIKE ? ESCAPE '\\' COLLATE NOCASE OR u.display_name LIKE ? ESCAPE '\\' COLLATE NOCASE OR COALESCE(d.title, '') LIKE ? ESCAPE '\\' COLLATE NOCASE OR a.metadata_json LIKE ? ESCAPE '\\' COLLATE NOCASE)",
    );
    params.push(escaped, escaped, escaped, escaped, escaped);
  }

  const whereClause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const { results } = await c.env.DB.prepare(
    `SELECT a.id, a.user_id, a.document_id, a.action, a.metadata_json, a.created_at,
            u.display_name AS user_name, u.username AS user_username, u.avatar_color AS user_avatar_color,
            d.title AS document_title
     FROM activity_logs a
     INNER JOIN users u ON u.id = a.user_id
     LEFT JOIN documents d ON d.id = a.document_id
     ${whereClause}
     ORDER BY a.created_at DESC
     LIMIT 150`,
  )
    .bind(...params)
    .all<{
      id: string;
      user_id: string;
      document_id: string | null;
      action: string;
      metadata_json: string;
      created_at: number;
      user_name: string;
      user_username: string;
      user_avatar_color: string;
      document_title: string | null;
    }>();

  const logs: AdminAuditLogRecord[] = (results ?? []).map((row) => {
    let metadata: Record<string, unknown> = {};
    try {
      const parsed = JSON.parse(row.metadata_json || '{}');
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        metadata = parsed as Record<string, unknown>;
      }
    } catch {
      metadata = {};
    }
    return {
      id: row.id,
      userId: row.user_id,
      userName: row.user_name,
      userUsername: row.user_username,
      userAvatarColor: row.user_avatar_color,
      documentId: row.document_id ?? null,
      documentTitle: row.document_title ?? null,
      action: row.action,
      metadata,
      createdAt: row.created_at,
    };
  });

  return c.json({ logs });
});
