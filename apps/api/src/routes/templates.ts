import { Hono } from 'hono';
import {
  DocumentTypeSchema,
  SaveCustomTemplateRequestSchema,
} from '@collabstudio/shared';
import type { AppContextEnv } from '../env';
import { generateId } from '../lib/crypto';
import {
  fetchRoomState,
  getOrgMembership,
  mapCustomTemplate,
  resolveDocumentAccess,
  type CustomTemplateRow,
} from '../lib/db';
import { parseJsonBody } from '../lib/validation';
import { requireAuth } from '../middleware/auth';

export const templateRoutes = new Hono<AppContextEnv>();

templateRoutes.use('*', requireAuth);

templateRoutes.get('/', async (c) => {
  const user = c.get('user')!;
  const typeParam = c.req.query('type');
  const orgId = (c.req.query('orgId') ?? '').trim() || null;

  const typeParsed = typeParam ? DocumentTypeSchema.safeParse(typeParam) : null;
  if (typeParam && (!typeParsed || !typeParsed.success)) {
    return c.json({ error: 'Invalid template type' }, 400);
  }

  const where: string[] = [];
  const params: (string | number)[] = [];

  if (orgId) {
    const member = await getOrgMembership(c.env.DB, orgId, user.id);
    if (!member) {
      return c.json({ error: 'Team not found or access denied' }, 403);
    }
    where.push('(t.org_id = ? OR (t.owner_id = ? AND t.org_id IS NULL))');
    params.push(orgId, user.id);
  } else {
    where.push(
      `(t.owner_id = ? OR t.org_id IN (SELECT org_id FROM organization_members WHERE user_id = ?))`,
    );
    params.push(user.id, user.id);
  }

  if (typeParsed && typeParsed.success) {
    where.push('t.type = ?');
    params.push(typeParsed.data);
  }

  const { results } = await c.env.DB.prepare(
    `SELECT id, owner_id, org_id, title, description, type, created_at, updated_at
     FROM custom_templates t
     WHERE ${where.join(' AND ')}
     ORDER BY t.updated_at DESC
     LIMIT 50`,
  )
    .bind(...params)
    .all<CustomTemplateRow>();

  return c.json({
    templates: (results ?? []).map(mapCustomTemplate),
  });
});

templateRoutes.post('/from-document/:docId', async (c) => {
  const user = c.get('user')!;
  const docId = c.req.param('docId');
  const parsed = await parseJsonBody(c, SaveCustomTemplateRequestSchema);
  if ('response' in parsed) return parsed.response;

  const access = await resolveDocumentAccess(c.env.DB, docId, user.id, {
    includeDeleted: false,
  });
  if (!access) {
    return c.json({ error: 'Document not found or access denied' }, 404);
  }

  const targetOrgId = parsed.data.orgId ?? access.document.org_id ?? null;
  if (targetOrgId) {
    const member = await getOrgMembership(c.env.DB, targetOrgId, user.id);
    if (!member) {
      return c.json({ error: 'Team not found or access denied' }, 403);
    }
  }

  const stateBytes = await fetchRoomState(c.env, docId);
  const id = generateId();
  const now = Date.now();

  await c.env.DB.prepare(
    `INSERT INTO custom_templates (id, owner_id, org_id, title, description, type, yjs_state, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      id,
      user.id,
      targetOrgId,
      parsed.data.title,
      parsed.data.description ?? '',
      access.document.type,
      stateBytes,
      now,
      now,
    )
    .run();

  const created = await c.env.DB.prepare(
    'SELECT id, owner_id, org_id, title, description, type, created_at, updated_at FROM custom_templates WHERE id = ?',
  )
    .bind(id)
    .first<CustomTemplateRow>();

  return c.json({ template: mapCustomTemplate(created!) }, 201);
});

templateRoutes.delete('/:id', async (c) => {
  const user = c.get('user')!;
  const id = c.req.param('id');

  const existing = await c.env.DB.prepare(
    'SELECT id, owner_id, org_id FROM custom_templates WHERE id = ?',
  )
    .bind(id)
    .first<{ id: string; owner_id: string; org_id: string | null }>();

  if (!existing) {
    return c.json({ error: 'Template not found' }, 404);
  }

  let canDelete = existing.owner_id === user.id;
  if (!canDelete && existing.org_id) {
    const member = await getOrgMembership(c.env.DB, existing.org_id, user.id);
    if (member && (member.role === 'owner' || member.role === 'admin')) {
      canDelete = true;
    }
  }
  if (!canDelete) {
    return c.json({ error: 'Permission denied' }, 403);
  }

  await c.env.DB.prepare('DELETE FROM custom_templates WHERE id = ?').bind(id).run();
  return c.json({ ok: true });
});
