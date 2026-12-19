import { Hono } from 'hono';
import {
  CreateFolderRequestSchema,
  UpdateFolderRequestSchema,
} from '@collabstudio/shared';
import type { AppContextEnv } from '../env';
import { generateId } from '../lib/crypto';
import { mapFolder, type FolderRow } from '../lib/db';
import { parseJsonBody } from '../lib/validation';
import { requireAuth } from '../middleware/auth';

export const folderRoutes = new Hono<AppContextEnv>();

folderRoutes.use('*', requireAuth);

folderRoutes.get('/', async (c) => {
  const user = c.get('user')!;
  const { results } = await c.env.DB.prepare(
    `SELECT f.*,
            (SELECT COUNT(*) FROM documents d WHERE d.folder_id = f.id AND d.deleted_at IS NULL) AS document_count
     FROM folders f
     WHERE f.owner_id = ?
     ORDER BY f.name COLLATE NOCASE ASC`,
  )
    .bind(user.id)
    .all<FolderRow>();

  return c.json({
    folders: (results ?? []).map(mapFolder),
  });
});

folderRoutes.post('/', async (c) => {
  const user = c.get('user')!;
  const parsed = await parseJsonBody(c, CreateFolderRequestSchema);
  if ('response' in parsed) return parsed.response;

  const { name, color, parentId } = parsed.data;

  if (parentId) {
    const parent = await c.env.DB.prepare('SELECT id FROM folders WHERE id = ? AND owner_id = ?')
      .bind(parentId, user.id)
      .first<{ id: string }>();
    if (!parent) {
      return c.json({ error: 'Parent folder not found' }, 404);
    }
  }

  const id = generateId();
  const now = Date.now();
  const chosenColor = color ?? '#1D4ED8';

  await c.env.DB.prepare(
    `INSERT INTO folders (id, owner_id, name, color, parent_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(id, user.id, name, chosenColor, parentId ?? null, now, now)
    .run();

  const row = await c.env.DB.prepare(
    'SELECT *, 0 AS document_count FROM folders WHERE id = ?',
  )
    .bind(id)
    .first<FolderRow>();

  return c.json({ folder: mapFolder(row!) }, 201);
});

folderRoutes.patch('/:id', async (c) => {
  const user = c.get('user')!;
  const folderId = c.req.param('id');
  const parsed = await parseJsonBody(c, UpdateFolderRequestSchema);
  if ('response' in parsed) return parsed.response;

  const existing = await c.env.DB.prepare('SELECT * FROM folders WHERE id = ? AND owner_id = ?')
    .bind(folderId, user.id)
    .first<FolderRow>();
  if (!existing) {
    return c.json({ error: 'Folder not found' }, 404);
  }

  const updates: string[] = [];
  const params: (string | number)[] = [];

  if (parsed.data.name !== undefined) {
    updates.push('name = ?');
    params.push(parsed.data.name);
  }
  if (parsed.data.color !== undefined) {
    updates.push('color = ?');
    params.push(parsed.data.color);
  }

  if (updates.length > 0) {
    updates.push('updated_at = ?');
    params.push(Date.now(), folderId);
    await c.env.DB.prepare(`UPDATE folders SET ${updates.join(', ')} WHERE id = ?`)
      .bind(...params)
      .run();
  }

  const updated = await c.env.DB.prepare(
    `SELECT f.*,
            (SELECT COUNT(*) FROM documents d WHERE d.folder_id = f.id AND d.deleted_at IS NULL) AS document_count
     FROM folders f
     WHERE f.id = ?`,
  )
    .bind(folderId)
    .first<FolderRow>();

  return c.json({ folder: mapFolder(updated!) });
});

folderRoutes.delete('/:id', async (c) => {
  const user = c.get('user')!;
  const folderId = c.req.param('id');

  const existing = await c.env.DB.prepare('SELECT id FROM folders WHERE id = ? AND owner_id = ?')
    .bind(folderId, user.id)
    .first<{ id: string }>();
  if (!existing) {
    return c.json({ error: 'Folder not found' }, 404);
  }

  // Move documents inside this folder back to root before deleting folder.
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE documents SET folder_id = NULL, updated_at = ? WHERE folder_id = ?').bind(
      Date.now(),
      folderId,
    ),
    c.env.DB.prepare('DELETE FROM folders WHERE id = ?').bind(folderId),
  ]);

  return c.json({ ok: true });
});
