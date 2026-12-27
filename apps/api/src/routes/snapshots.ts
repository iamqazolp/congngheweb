import { Hono } from 'hono';
import {
  canRestoreSnapshot,
  CreateSnapshotRequestSchema,
} from '@collabstudio/shared';
import type { AppContextEnv } from '../env';
import { bytesToBase64, generateId, toUint8Array } from '../lib/crypto';
import {
  fetchRoomState,
  logActivity,
  mapSnapshot,
  resolveDocumentAccess,
  restoreRoomState,
  summarizeYjsState,
  type SnapshotJoinedRow,
} from '../lib/db';
import { readShareCredentials } from '../lib/share';
import { optionalAuth, requireAuth } from '../middleware/auth';

export const snapshotRoutes = new Hono<AppContextEnv>();

snapshotRoutes.get('/:id/snapshots', optionalAuth, async (c) => {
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
    `SELECT s.id, s.document_id, s.label, s.created_by, s.preview_summary, s.created_at,
            u.username AS creator_username,
            u.email AS creator_email,
            u.display_name AS creator_display_name,
            u.avatar_color AS creator_avatar_color
     FROM document_snapshots s
     JOIN users u ON u.id = s.created_by
     WHERE s.document_id = ?
     ORDER BY s.created_at DESC
     LIMIT 100`,
  )
    .bind(documentId)
    .all<SnapshotJoinedRow>();

  return c.json({
    snapshots: (results ?? []).map(mapSnapshot),
  });
});

snapshotRoutes.post('/:id/snapshots', requireAuth, async (c) => {
  const user = c.get('user')!;
  const documentId = c.req.param('id');
  const share = readShareCredentials(c, documentId);

  let label = '';
  try {
    const rawText = await c.req.text();
    if (rawText.trim().length > 0) {
      const parsed = CreateSnapshotRequestSchema.safeParse(JSON.parse(rawText));
      if (!parsed.success) {
        return c.json({ error: parsed.error.issues[0]?.message ?? 'Invalid snapshot label' }, 400);
      }
      label = parsed.data.label ?? '';
    }
  } catch {
    return c.json({ error: 'Invalid JSON request body' }, 400);
  }

  const access = await resolveDocumentAccess(c.env.DB, documentId, user.id, {
    ...share,
    includeDeleted: false,
  });
  if (!access) {
    return c.json({ error: 'Document not found or access denied' }, 404);
  }
  if (!canRestoreSnapshot(access.role)) {
    return c.json({ error: 'Only editors and owners can create snapshots' }, 403);
  }

  const liveBytes = await fetchRoomState(c.env, documentId);
  const previewSummary = summarizeYjsState(liveBytes, access.document.type);
  const now = Date.now();
  const snapId = generateId();
  const finalLabel =
    label.trim() ||
    `Snapshot ${new Date(now).toISOString().slice(0, 16).replace('T', ' ')} UTC`;

  await c.env.DB.prepare(
    `INSERT INTO document_snapshots (id, document_id, label, created_by, yjs_state, preview_summary, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(snapId, documentId, finalLabel, user.id, liveBytes, previewSummary, now)
    .run();

  await logActivity(c.env.DB, {
    userId: user.id,
    documentId,
    action: 'snapshot.created',
    metadata: { snapshotId: snapId, label: finalLabel },
  });

  const joined = await c.env.DB.prepare(
    `SELECT s.id, s.document_id, s.label, s.created_by, s.preview_summary, s.created_at,
            u.username AS creator_username,
            u.email AS creator_email,
            u.display_name AS creator_display_name,
            u.avatar_color AS creator_avatar_color
     FROM document_snapshots s
     JOIN users u ON u.id = s.created_by
     WHERE s.id = ?`,
  )
    .bind(snapId)
    .first<SnapshotJoinedRow>();

  return c.json({ snapshot: mapSnapshot(joined!) }, 201);
});

snapshotRoutes.post('/:id/snapshots/:snapId/restore', requireAuth, async (c) => {
  const user = c.get('user')!;
  const documentId = c.req.param('id');
  const snapId = c.req.param('snapId');
  const share = readShareCredentials(c, documentId);

  const access = await resolveDocumentAccess(c.env.DB, documentId, user.id, {
    ...share,
    includeDeleted: false,
  });
  if (!access) {
    return c.json({ error: 'Document not found or access denied' }, 404);
  }
  if (!canRestoreSnapshot(access.role)) {
    return c.json({ error: 'Only editors and owners can restore snapshots' }, 403);
  }

  const snap = await c.env.DB.prepare(
    'SELECT id, label, yjs_state FROM document_snapshots WHERE id = ? AND document_id = ?',
  )
    .bind(snapId, documentId)
    .first<{ id: string; label: string; yjs_state: unknown }>();

  if (!snap) {
    return c.json({ error: 'Snapshot not found' }, 404);
  }

  const bytes = toUint8Array(snap.yjs_state);
  const stateBase64 = bytesToBase64(bytes);

  await restoreRoomState(c.env, documentId, {
    stateBase64,
    snapshotId: snap.id,
    label: snap.label,
    restoredBy: user.id,
    restoredByName: user.displayName,
  });

  await c.env.DB.prepare('UPDATE documents SET updated_at = ? WHERE id = ?')
    .bind(Date.now(), documentId)
    .run();

  await logActivity(c.env.DB, {
    userId: user.id,
    documentId,
    action: 'snapshot.restored',
    metadata: { snapshotId: snap.id, label: snap.label },
  });

  return c.json({ ok: true, snapshotId: snap.id, label: snap.label });
});
