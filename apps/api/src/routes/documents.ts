import { Hono } from 'hono';
import * as Y from 'yjs';
import {
  canEdit,
  CreateDocumentRequestSchema,
  DocumentScopeSchema,
  DocumentTypeSchema,
  isOwner,
  seedDocFromMarkdown,
  seedYDocFromTemplate,
  UpdateDocumentRequestSchema,
  type DocumentDetailResponse,
  type DocumentRecord,
  type DocumentScope,
  type Role,
  type UserSummary,
} from '@collabstudio/shared';
import type { AppContextEnv } from '../env';
import { base64ToBytes, generateId } from '../lib/crypto';
import {
  broadcastRoomEvent,
  copyDocumentFiles,
  deleteDocumentsWithContent,
  fetchRoomState,
  getDocumentCollaborators,
  getOrgMembership,
  isShareLinkLocked,
  logActivity,
  mapDocument,
  resolveDocumentAccess,
  seedRoomState,
  type DocumentRow,
} from '../lib/db';
import { readShareCredentials } from '../lib/share';
import { parseJsonBody } from '../lib/validation';
import { optionalAuth, requireAuth } from '../middleware/auth';

export const documentRoutes = new Hono<AppContextEnv>();

documentRoutes.get('/', requireAuth, async (c) => {
  const user = c.get('user')!;

  const scopeParam = c.req.query('scope') ?? 'all';
  const scopeParsed = DocumentScopeSchema.safeParse(scopeParam);
  const scope: DocumentScope = scopeParsed.success ? scopeParsed.data : 'all';

  const typeParam = c.req.query('type');
  const typeParsed = typeParam ? DocumentTypeSchema.safeParse(typeParam) : null;
  if (typeParam && (!typeParsed || !typeParsed.success)) {
    return c.json({ error: 'Invalid document type filter' }, 400);
  }

  const folderId = c.req.query('folderId');
  const orgId = (c.req.query('orgId') ?? '').trim() || null;
  const q = (c.req.query('q') ?? '').trim();

  if (orgId) {
    const member = await getOrgMembership(c.env.DB, orgId, user.id);
    if (!member) {
      return c.json({ error: 'Team not found or access denied' }, 403);
    }
  }

  const where: string[] = [];
  const params: (string | number)[] = [user.id, user.id];

  // Scope filter
  if (orgId) {
    where.push('d.org_id = ?');
    params.push(orgId);
    if (scope === 'trash') {
      where.push('d.deleted_at IS NOT NULL');
    } else {
      where.push('d.deleted_at IS NULL');
      if (scope === 'owned') {
        where.push('d.owner_id = ?');
        params.push(user.id);
      } else if (scope === 'starred') {
        where.push('d.is_starred = 1');
      }
    }
  } else if (scope === 'trash') {
    where.push('d.org_id IS NULL AND d.owner_id = ? AND d.deleted_at IS NOT NULL');
    params.push(user.id);
  } else {
    where.push('d.deleted_at IS NULL');
    if (scope === 'owned') {
      where.push('d.org_id IS NULL AND d.owner_id = ?');
      params.push(user.id);
    } else if (scope === 'shared') {
      where.push('d.owner_id != ? AND dp.user_id IS NOT NULL');
      params.push(user.id);
    } else if (scope === 'starred') {
      where.push('d.org_id IS NULL AND (d.owner_id = ? OR dp.user_id IS NOT NULL) AND d.is_starred = 1');
      params.push(user.id);
    } else {
      // 'all' | 'recent' in personal workspace
      where.push('d.org_id IS NULL AND (d.owner_id = ? OR dp.user_id IS NOT NULL)');
      params.push(user.id);
    }
  }

  if (typeParsed && typeParsed.success) {
    where.push('d.type = ?');
    params.push(typeParsed.data);
  }

  if (folderId !== undefined && folderId !== '') {
    if (folderId === 'root' || folderId === 'null') {
      where.push('d.folder_id IS NULL');
    } else {
      where.push('d.folder_id = ?');
      params.push(folderId);
    }
  }

  if (q.length > 0) {
    where.push("d.title LIKE ? ESCAPE '\\' COLLATE NOCASE");
    params.push(`%${q.replace(/[\\%_]/g, '\\$&')}%`);
  }

  const orderBy =
    scope === 'trash'
      ? 'd.deleted_at DESC'
      : scope === 'recent'
        ? 'd.last_opened_at DESC'
        : 'd.updated_at DESC';

  const limitClause = scope === 'recent' ? 'LIMIT 20' : 'LIMIT 200';

  const sql = `
    SELECT d.*,
           o.name AS org_name,
           u.username AS owner_username,
           u.email AS owner_email,
           u.display_name AS owner_display_name,
           u.avatar_color AS owner_avatar_color,
           CASE
             WHEN d.owner_id = ? THEN 'owner'
             WHEN dp.role IS NOT NULL THEN dp.role
             WHEN d.org_id IS NOT NULL THEN 'editor'
             ELSE NULL
           END AS my_role,
           (SELECT COUNT(*) FROM document_permissions dp2 WHERE dp2.document_id = d.id) AS collaborator_count
    FROM documents d
    JOIN users u ON u.id = d.owner_id
    LEFT JOIN organizations o ON o.id = d.org_id
    LEFT JOIN document_permissions dp ON dp.document_id = d.id AND dp.user_id = ?
    WHERE ${where.join(' AND ')}
    ORDER BY ${orderBy}
    ${limitClause}
  `;

  const { results } = await c.env.DB.prepare(sql).bind(...params).all<DocumentRow>();

  const documents: DocumentRecord[] = (results ?? []).map((row) =>
    mapDocument(row, {
      role: (row.my_role as Role | undefined) ?? (row.owner_id === user.id ? 'owner' : undefined),
    }),
  );

  return c.json({ documents });
});

documentRoutes.post('/', requireAuth, async (c) => {
  const user = c.get('user')!;
  const parsed = await parseJsonBody(c, CreateDocumentRequestSchema);
  if ('response' in parsed) return parsed.response;

  const {
    title,
    type,
    folderId,
    orgId,
    template,
    initialMarkdown,
    initialState,
    customTemplateId,
  } = parsed.data;
  const resolvedOrgId = orgId ?? null;

  if (resolvedOrgId) {
    const member = await getOrgMembership(c.env.DB, resolvedOrgId, user.id);
    if (!member) {
      return c.json({ error: 'Team not found or access denied' }, 403);
    }
  }

  if (folderId) {
    const folder = resolvedOrgId
      ? await c.env.DB.prepare('SELECT id FROM folders WHERE id = ? AND org_id = ?')
          .bind(folderId, resolvedOrgId)
          .first<{ id: string }>()
      : await c.env.DB.prepare('SELECT id FROM folders WHERE id = ? AND owner_id = ? AND org_id IS NULL')
          .bind(folderId, user.id)
          .first<{ id: string }>();
    if (!folder) {
      return c.json({ error: 'Folder not found' }, 404);
    }
  }

  const docId = generateId();
  const permId = generateId();
  const now = Date.now();

  await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT INTO documents (id, title, type, owner_id, org_id, folder_id, is_starred, share_mode, share_token, deleted_at, created_at, updated_at, last_opened_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, 'off', NULL, NULL, ?, ?, ?)`,
    ).bind(docId, title, type, user.id, resolvedOrgId, folderId ?? null, now, now, now),
    c.env.DB.prepare(
      `INSERT INTO document_permissions (id, document_id, user_id, role, invited_by, created_at, updated_at)
       VALUES (?, ?, ?, 'owner', ?, ?, ?)`,
    ).bind(permId, docId, user.id, user.id, now, now),
  ]);

  // Seed initial CRDT document content inside CollabRoom Durable Object.
  try {
    let seededFromCustom = false;
    if (initialState) {
      await seedRoomState(c.env, docId, base64ToBytes(initialState));
      seededFromCustom = true;
    } else if (customTemplateId) {
      const tpl = await c.env.DB.prepare(
        'SELECT owner_id, org_id, type, yjs_state FROM custom_templates WHERE id = ? LIMIT 1',
      )
        .bind(customTemplateId)
        .first<{
          owner_id: string;
          org_id: string | null;
          type: string;
          yjs_state: ArrayBuffer | Uint8Array | number[];
        }>();

      if (tpl && tpl.type === type) {
        const canUse =
          tpl.owner_id === user.id ||
          (tpl.org_id ? Boolean(await getOrgMembership(c.env.DB, tpl.org_id, user.id)) : false);
        if (canUse && tpl.yjs_state) {
          const bytes =
            tpl.yjs_state instanceof Uint8Array
              ? tpl.yjs_state
              : tpl.yjs_state instanceof ArrayBuffer
                ? new Uint8Array(tpl.yjs_state)
                : new Uint8Array(tpl.yjs_state);
          if (bytes.byteLength > 0) {
            await seedRoomState(c.env, docId, bytes);
            seededFromCustom = true;
          }
        }
      }
    }

    if (!seededFromCustom) {
      const ydoc = new Y.Doc();
      if (type === 'doc' && initialMarkdown && initialMarkdown.trim().length > 0) {
        seedDocFromMarkdown(ydoc, initialMarkdown);
      } else {
        seedYDocFromTemplate(ydoc, type, template ?? 'blank');
      }
      const state = Y.encodeStateAsUpdate(ydoc);
      if (state.byteLength > 0) {
        await seedRoomState(c.env, docId, state);
      }
    }
  } catch (err) {
    console.error('[documents:seed:error]', err);
    if (initialState) {
      // An import without its content is worse than no import
      await deleteDocumentsWithContent(c.env, { documentId: docId }, () =>
        c.env.DB.prepare('DELETE FROM documents WHERE id = ?').bind(docId).run(),
      );
      return c.json({ error: 'The file content could not be imported' }, 400);
    }
  }

  await logActivity(c.env.DB, {
    userId: user.id,
    documentId: docId,
    action: 'document.created',
    metadata: { title, type, template: template ?? 'blank' },
  });

  const access = await resolveDocumentAccess(c.env.DB, docId, user.id);
  const collaborators = await getDocumentCollaborators(c.env.DB, docId);
  const owner: UserSummary = access!.owner;

  const payload: DocumentDetailResponse = {
    document: mapDocument(access!.document, { role: 'owner' }),
    role: 'owner',
    owner,
    collaborators,
  };

  return c.json(payload, 201);
});

documentRoutes.get('/:id', optionalAuth, async (c) => {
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
    if (await isShareLinkLocked(c.env.DB, documentId, shareToken)) {
      return c.json(
        {
          error: 'This shared document is password-protected',
          code: 'SHARE_PASSWORD_REQUIRED',
          shareToken,
        },
        403,
      );
    }
    return c.json({ error: 'Document not found or access denied' }, 404);
  }

  // Update last_opened_at
  const now = Date.now();
  await c.env.DB.prepare('UPDATE documents SET last_opened_at = ? WHERE id = ?')
    .bind(now, documentId)
    .run();
  access.document.last_opened_at = now;

  // Return collaborator list only for authenticated users (avoid leaking emails via anon share link)
  const collaborators = user ? await getDocumentCollaborators(c.env.DB, documentId) : [];

  const payload: DocumentDetailResponse = {
    document: mapDocument(access.document, {
      role: access.role,
      includeShareToken: access.role === 'owner' || access.grantedByShareToken,
    }),
    role: access.role,
    owner: access.owner,
    collaborators,
  };

  return c.json(payload);
});

documentRoutes.patch('/:id', requireAuth, async (c) => {
  const user = c.get('user')!;
  const documentId = c.req.param('id');
  const parsed = await parseJsonBody(c, UpdateDocumentRequestSchema);
  if ('response' in parsed) return parsed.response;

  const access = await resolveDocumentAccess(c.env.DB, documentId, user.id, {
    includeDeleted: false,
  });
  if (!access) {
    return c.json({ error: 'Document not found or access denied' }, 404);
  }

  const { title, folderId, isStarred } = parsed.data;
  const updates: string[] = [];
  const params: (string | number | null)[] = [];
  let renamedTitle: string | null = null;

  if (title !== undefined) {
    if (!canEdit(access.role)) {
      return c.json({ error: 'Only editors and owners can rename this document' }, 403);
    }
    updates.push('title = ?');
    params.push(title);
    renamedTitle = title;
  }

  if (folderId !== undefined) {
    if (!isOwner(access.role)) {
      return c.json({ error: 'Only the owner can move this document between folders' }, 403);
    }
    if (folderId !== null) {
      const folder = await c.env.DB.prepare('SELECT id FROM folders WHERE id = ? AND owner_id = ?')
        .bind(folderId, user.id)
        .first<{ id: string }>();
      if (!folder) {
        return c.json({ error: 'Target folder not found' }, 404);
      }
    }
    updates.push('folder_id = ?');
    params.push(folderId);
  }

  if (isStarred !== undefined) {
    updates.push('is_starred = ?');
    params.push(isStarred ? 1 : 0);
  }

  const now = Date.now();
  if (updates.length > 0) {
    updates.push('updated_at = ?');
    params.push(now, documentId);
    await c.env.DB.prepare(`UPDATE documents SET ${updates.join(', ')} WHERE id = ?`)
      .bind(...params)
      .run();
  }

  if (renamedTitle !== null) {
    await logActivity(c.env.DB, {
      userId: user.id,
      documentId,
      action: 'document.renamed',
      metadata: { title: renamedTitle },
    });
    await broadcastRoomEvent(c.env, documentId, {
      type: 'document_renamed',
      title: renamedTitle,
      updatedBy: user.id,
      timestamp: now,
    });
  }

  const updated = await resolveDocumentAccess(c.env.DB, documentId, user.id);
  return c.json({
    document: mapDocument(updated!.document, { role: updated!.role }),
    role: updated!.role,
  });
});

documentRoutes.post('/:id/duplicate', requireAuth, async (c) => {
  const user = c.get('user')!;
  const sourceId = c.req.param('id');
  const share = readShareCredentials(c, sourceId);

  const access = await resolveDocumentAccess(c.env.DB, sourceId, user.id, {
    ...share,
    includeDeleted: false,
  });
  if (!access) {
    return c.json({ error: 'Document not found or access denied' }, 404);
  }

  const src = access.document;
  const newId = generateId();
  const permId = generateId();
  const now = Date.now();
  const copyTitle = `${src.title.slice(0, 113)} (Copy)`;
  // Team members get the copy next to the original, everyone else in their personal files
  const isTeamCopy = Boolean(
    src.org_id && (await getOrgMembership(c.env.DB, src.org_id, user.id)),
  );
  const targetOrgId = isTeamCopy ? src.org_id : null;
  const targetFolderId =
    isTeamCopy || (!src.org_id && src.owner_id === user.id) ? src.folder_id : null;

  await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT INTO documents (id, title, type, owner_id, org_id, folder_id, is_starred, share_mode, share_token, deleted_at, created_at, updated_at, last_opened_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, 'off', NULL, NULL, ?, ?, ?)`,
    ).bind(newId, copyTitle, src.type, user.id, targetOrgId, targetFolderId, now, now, now),
    c.env.DB.prepare(
      `INSERT INTO document_permissions (id, document_id, user_id, role, invited_by, created_at, updated_at)
       VALUES (?, ?, ?, 'owner', ?, ?, ?)`,
    ).bind(permId, newId, user.id, user.id, now, now),
  ]);

  try {
    const liveState = await fetchRoomState(c.env, sourceId);
    if (liveState.byteLength > 0) {
      await seedRoomState(c.env, newId, liveState);
    }
    // Guests cannot store files
    if (!user.isGuest) await copyDocumentFiles(c.env, sourceId, newId, user.id);
  } catch (err) {
    console.error('[documents:duplicate:error]', err);
    await deleteDocumentsWithContent(c.env, { documentId: newId }, () =>
      c.env.DB.prepare('DELETE FROM documents WHERE id = ?').bind(newId).run(),
    );
    return c.json({ error: 'The document could not be copied. Try again.' }, 500);
  }

  await logActivity(c.env.DB, {
    userId: user.id,
    documentId: newId,
    action: 'document.duplicated',
    metadata: { sourceDocumentId: sourceId, title: copyTitle },
  });

  const created = await resolveDocumentAccess(c.env.DB, newId, user.id);
  const collaborators = await getDocumentCollaborators(c.env.DB, newId);

  return c.json(
    {
      document: mapDocument(created!.document, { role: 'owner' }),
      role: 'owner',
      owner: created!.owner,
      collaborators,
    },
    201,
  );
});

documentRoutes.delete('/:id', requireAuth, async (c) => {
  const user = c.get('user')!;
  const documentId = c.req.param('id');
  const permanent = c.req.query('permanent') === 'true';

  const access = await resolveDocumentAccess(c.env.DB, documentId, user.id, {
    includeDeleted: true,
  });
  if (!access) {
    return c.json({ error: 'Document not found or access denied' }, 404);
  }
  if (!isOwner(access.role)) {
    return c.json({ error: 'Only the document owner can delete this document' }, 403);
  }

  if (permanent) {
    await deleteDocumentsWithContent(c.env, { documentId }, () =>
      c.env.DB.prepare('DELETE FROM documents WHERE id = ?').bind(documentId).run(),
    );
    await logActivity(c.env.DB, {
      userId: user.id,
      documentId: null,
      action: 'document.deleted_permanent',
      metadata: { title: access.document.title, type: access.document.type },
    });
    return c.json({ ok: true, permanent: true });
  }

  const now = Date.now();
  await c.env.DB.prepare('UPDATE documents SET deleted_at = ?, updated_at = ? WHERE id = ?')
    .bind(now, now, documentId)
    .run();

  await logActivity(c.env.DB, {
    userId: user.id,
    documentId,
    action: 'document.trashed',
    metadata: { title: access.document.title },
  });

  return c.json({ ok: true, permanent: false, deletedAt: now });
});

documentRoutes.post('/:id/restore', requireAuth, async (c) => {
  const user = c.get('user')!;
  const documentId = c.req.param('id');

  const access = await resolveDocumentAccess(c.env.DB, documentId, user.id, {
    includeDeleted: true,
  });
  if (!access) {
    return c.json({ error: 'Document not found or access denied' }, 404);
  }
  if (!isOwner(access.role)) {
    return c.json({ error: 'Only the document owner can restore this document' }, 403);
  }

  const now = Date.now();
  await c.env.DB.prepare('UPDATE documents SET deleted_at = NULL, updated_at = ? WHERE id = ?')
    .bind(now, documentId)
    .run();

  await logActivity(c.env.DB, {
    userId: user.id,
    documentId,
    action: 'document.restored',
    metadata: { title: access.document.title },
  });

  const restored = await resolveDocumentAccess(c.env.DB, documentId, user.id);
  return c.json({
    document: mapDocument(restored!.document, { role: restored!.role }),
    role: restored!.role,
  });
});
