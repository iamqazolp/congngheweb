import { Hono } from 'hono';
import {
  CreateOrganizationRequestSchema,
  InviteOrgMemberRequestSchema,
  UpdateOrgMemberRequestSchema,
  UpdateOrganizationRequestSchema,
  type OrganizationDetailResponse,
  type OrgRole,
} from '@collabstudio/shared';
import type { AppContextEnv } from '../env';
import { generateId, pickAvatarColor } from '../lib/crypto';
import {
  createNotification,
  getOrgMembership,
  logActivity,
  mapOrganization,
  mapOrganizationMember,
  type OrganizationMemberJoinedRow,
  type OrganizationRow,
} from '../lib/db';
import { parseJsonBody } from '../lib/validation';
import { requireAuth } from '../middleware/auth';

function slugifyOrg(name: string): string {
  const base = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36);
  return base || 'team';
}

async function allocateOrgSlug(db: D1Database, name: string): Promise<string> {
  const base = slugifyOrg(name);
  let candidate = base;
  for (let i = 0; i < 8; i++) {
    const existing = await db
      .prepare('SELECT id FROM organizations WHERE slug = ? COLLATE NOCASE LIMIT 1')
      .bind(candidate)
      .first<{ id: string }>();
    if (!existing) return candidate;
    candidate = `${base}-${Math.floor(100 + Math.random() * 900)}`;
  }
  return `${base}-${generateId().slice(0, 6)}`;
}

function canManageOrg(role: OrgRole | null | undefined): boolean {
  return role === 'owner' || role === 'admin';
}

export const organizationRoutes = new Hono<AppContextEnv>();

organizationRoutes.use('*', requireAuth);

organizationRoutes.get('/', async (c) => {
  const user = c.get('user')!;
  const { results } = await c.env.DB.prepare(
    `SELECT o.*,
            om.role AS my_role,
            (SELECT COUNT(*) FROM organization_members m2 WHERE m2.org_id = o.id) AS member_count,
            (SELECT COUNT(*) FROM documents d WHERE d.org_id = o.id AND d.deleted_at IS NULL) AS document_count
     FROM organizations o
     JOIN organization_members om ON om.org_id = o.id AND om.user_id = ?
     ORDER BY o.name COLLATE NOCASE ASC`,
  )
    .bind(user.id)
    .all<OrganizationRow>();

  return c.json({
    organizations: (results ?? []).map(mapOrganization),
  });
});

organizationRoutes.post('/', async (c) => {
  const user = c.get('user')!;
  const parsed = await parseJsonBody(c, CreateOrganizationRequestSchema);
  if ('response' in parsed) return parsed.response;

  const { name, description, avatarColor } = parsed.data;
  const orgId = generateId();
  const memberId = generateId();
  const slug = await allocateOrgSlug(c.env.DB, name);
  const chosenColor = avatarColor ?? pickAvatarColor(name);
  const now = Date.now();

  await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT INTO organizations (id, name, slug, description, avatar_color, owner_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(orgId, name, slug, description ?? '', chosenColor, user.id, now, now),
    c.env.DB.prepare(
      `INSERT INTO organization_members (id, org_id, user_id, role, invited_by, created_at, updated_at)
       VALUES (?, ?, ?, 'owner', ?, ?, ?)`,
    ).bind(memberId, orgId, user.id, user.id, now, now),
  ]);

  await logActivity(c.env.DB, {
    userId: user.id,
    action: 'org.created',
    metadata: { orgId, name, slug },
  });

  const row = await c.env.DB.prepare(
    `SELECT o.*, 'owner' AS my_role, 1 AS member_count, 0 AS document_count
     FROM organizations o WHERE o.id = ?`,
  )
    .bind(orgId)
    .first<OrganizationRow>();

  return c.json({ organization: mapOrganization(row!) }, 201);
});

organizationRoutes.get('/:id', async (c) => {
  const user = c.get('user')!;
  const orgId = c.req.param('id');

  const membership = await getOrgMembership(c.env.DB, orgId, user.id);
  if (!membership) {
    return c.json({ error: 'Team not found or access denied' }, 404);
  }

  const orgRow = await c.env.DB.prepare(
    `SELECT o.*,
            ? AS my_role,
            (SELECT COUNT(*) FROM organization_members m2 WHERE m2.org_id = o.id) AS member_count,
            (SELECT COUNT(*) FROM documents d WHERE d.org_id = o.id AND d.deleted_at IS NULL) AS document_count
     FROM organizations o
     WHERE o.id = ?`,
  )
    .bind(membership.role, orgId)
    .first<OrganizationRow>();

  if (!orgRow) {
    return c.json({ error: 'Team not found' }, 404);
  }

  const { results } = await c.env.DB.prepare(
    `SELECT om.*,
            u.username AS user_username,
            u.email AS user_email,
            u.display_name AS user_display_name,
            u.avatar_color AS user_avatar_color
     FROM organization_members om
     JOIN users u ON u.id = om.user_id
     WHERE om.org_id = ?
     ORDER BY CASE om.role WHEN 'owner' THEN 1 WHEN 'admin' THEN 2 ELSE 3 END, om.created_at ASC`,
  )
    .bind(orgId)
    .all<OrganizationMemberJoinedRow>();

  const payload: OrganizationDetailResponse = {
    organization: mapOrganization(orgRow),
    role: membership.role,
    members: (results ?? []).map(mapOrganizationMember),
  };

  return c.json(payload);
});

organizationRoutes.patch('/:id', async (c) => {
  const user = c.get('user')!;
  const orgId = c.req.param('id');

  const membership = await getOrgMembership(c.env.DB, orgId, user.id);
  if (!membership) {
    return c.json({ error: 'Team not found or access denied' }, 404);
  }
  if (!canManageOrg(membership.role)) {
    return c.json({ error: 'Only team owners and admins can update settings' }, 403);
  }

  const parsed = await parseJsonBody(c, UpdateOrganizationRequestSchema);
  if ('response' in parsed) return parsed.response;

  const updates: string[] = [];
  const params: (string | number)[] = [];

  if (parsed.data.name !== undefined) {
    updates.push('name = ?');
    params.push(parsed.data.name);
  }
  if (parsed.data.description !== undefined) {
    updates.push('description = ?');
    params.push(parsed.data.description);
  }
  if (parsed.data.avatarColor !== undefined) {
    updates.push('avatar_color = ?');
    params.push(parsed.data.avatarColor);
  }

  if (updates.length > 0) {
    updates.push('updated_at = ?');
    params.push(Date.now(), orgId);
    await c.env.DB.prepare(`UPDATE organizations SET ${updates.join(', ')} WHERE id = ?`)
      .bind(...params)
      .run();
  }

  const updated = await c.env.DB.prepare(
    `SELECT o.*,
            ? AS my_role,
            (SELECT COUNT(*) FROM organization_members m2 WHERE m2.org_id = o.id) AS member_count,
            (SELECT COUNT(*) FROM documents d WHERE d.org_id = o.id AND d.deleted_at IS NULL) AS document_count
     FROM organizations o
     WHERE o.id = ?`,
  )
    .bind(membership.role, orgId)
    .first<OrganizationRow>();

  return c.json({ organization: mapOrganization(updated!) });
});

organizationRoutes.delete('/:id', async (c) => {
  const user = c.get('user')!;
  const orgId = c.req.param('id');

  const membership = await getOrgMembership(c.env.DB, orgId, user.id);
  if (!membership) {
    return c.json({ error: 'Team not found or access denied' }, 404);
  }
  if (membership.role !== 'owner') {
    return c.json({ error: 'Only the team owner can delete this team' }, 403);
  }

  const now = Date.now();
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE documents SET org_id = NULL, folder_id = NULL, updated_at = ? WHERE org_id = ?').bind(
      now,
      orgId,
    ),
    c.env.DB.prepare('UPDATE folders SET org_id = NULL, updated_at = ? WHERE org_id = ?').bind(
      now,
      orgId,
    ),
    c.env.DB.prepare('DELETE FROM organizations WHERE id = ?').bind(orgId),
  ]);

  await logActivity(c.env.DB, {
    userId: user.id,
    action: 'org.deleted',
    metadata: { orgId },
  });

  return c.json({ ok: true });
});

organizationRoutes.post('/:id/members', async (c) => {
  const user = c.get('user')!;
  const orgId = c.req.param('id');

  const membership = await getOrgMembership(c.env.DB, orgId, user.id);
  if (!membership) {
    return c.json({ error: 'Team not found or access denied' }, 404);
  }
  if (!canManageOrg(membership.role)) {
    return c.json({ error: 'Only team owners and admins can invite members' }, 403);
  }

  const parsed = await parseJsonBody(c, InviteOrgMemberRequestSchema);
  if ('response' in parsed) return parsed.response;

  const targetUser = await c.env.DB.prepare(
    'SELECT id, username, email, display_name, avatar_color FROM users WHERE (email = ? COLLATE NOCASE OR username = ? COLLATE NOCASE) AND is_guest = 0 LIMIT 1',
  )
    .bind(parsed.data.emailOrUsername, parsed.data.emailOrUsername)
    .first<{
      id: string;
      username: string;
      email: string;
      display_name: string;
      avatar_color: string;
    }>();

  if (!targetUser) {
    return c.json({ error: 'No registered user found with that email or username' }, 404);
  }

  const existing = await c.env.DB.prepare(
    'SELECT id, role FROM organization_members WHERE org_id = ? AND user_id = ?',
  )
    .bind(orgId, targetUser.id)
    .first<{ id: string; role: OrgRole }>();

  const now = Date.now();
  if (existing) {
    if (existing.role === 'owner') {
      return c.json({ error: 'That user is already the team owner' }, 400);
    }
    await c.env.DB.prepare(
      'UPDATE organization_members SET role = ?, updated_at = ? WHERE id = ?',
    )
      .bind(parsed.data.role, now, existing.id)
      .run();
  } else {
    const memberId = generateId();
    await c.env.DB.prepare(
      `INSERT INTO organization_members (id, org_id, user_id, role, invited_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(memberId, orgId, targetUser.id, parsed.data.role, user.id, now, now)
      .run();
  }

  const joined = await c.env.DB.prepare(
    `SELECT om.*,
            u.username AS user_username,
            u.email AS user_email,
            u.display_name AS user_display_name,
            u.avatar_color AS user_avatar_color
     FROM organization_members om
     JOIN users u ON u.id = om.user_id
     WHERE om.org_id = ? AND om.user_id = ?`,
  )
    .bind(orgId, targetUser.id)
    .first<OrganizationMemberJoinedRow>();

  if (targetUser.id !== user.id) {
    const orgRow = await c.env.DB.prepare('SELECT name FROM organizations WHERE id = ?')
      .bind(orgId)
      .first<{ name: string }>();
    await createNotification(c.env.DB, {
      userId: targetUser.id,
      type: 'org.invited',
      title: `${user.displayName} added you to team "${orgRow?.name ?? 'Team'}"`,
      body: `You joined as ${parsed.data.role}.`,
      linkUrl: '/',
    });
  }

  return c.json({ member: mapOrganizationMember(joined!) }, existing ? 200 : 201);
});

organizationRoutes.patch('/:id/members/:userId', async (c) => {
  const user = c.get('user')!;
  const orgId = c.req.param('id');
  const targetUserId = c.req.param('userId');

  const membership = await getOrgMembership(c.env.DB, orgId, user.id);
  if (!membership) {
    return c.json({ error: 'Team not found or access denied' }, 404);
  }
  if (!canManageOrg(membership.role)) {
    return c.json({ error: 'Only team owners and admins can change member roles' }, 403);
  }

  const parsed = await parseJsonBody(c, UpdateOrgMemberRequestSchema);
  if ('response' in parsed) return parsed.response;

  const target = await c.env.DB.prepare(
    'SELECT id, role FROM organization_members WHERE org_id = ? AND user_id = ?',
  )
    .bind(orgId, targetUserId)
    .first<{ id: string; role: OrgRole }>();

  if (!target) {
    return c.json({ error: 'Member not found' }, 404);
  }
  if (target.role === 'owner') {
    return c.json({ error: 'Cannot change the role of the team owner' }, 400);
  }

  await c.env.DB.prepare('UPDATE organization_members SET role = ?, updated_at = ? WHERE id = ?')
    .bind(parsed.data.role, Date.now(), target.id)
    .run();

  const joined = await c.env.DB.prepare(
    `SELECT om.*,
            u.username AS user_username,
            u.email AS user_email,
            u.display_name AS user_display_name,
            u.avatar_color AS user_avatar_color
     FROM organization_members om
     JOIN users u ON u.id = om.user_id
     WHERE om.org_id = ? AND om.user_id = ?`,
  )
    .bind(orgId, targetUserId)
    .first<OrganizationMemberJoinedRow>();

  return c.json({ member: mapOrganizationMember(joined!) });
});

organizationRoutes.delete('/:id/members/:userId', async (c) => {
  const user = c.get('user')!;
  const orgId = c.req.param('id');
  const targetUserId = c.req.param('userId');

  const membership = await getOrgMembership(c.env.DB, orgId, user.id);
  if (!membership) {
    return c.json({ error: 'Team not found or access denied' }, 404);
  }

  const isSelf = targetUserId === user.id;
  if (!isSelf && !canManageOrg(membership.role)) {
    return c.json({ error: 'Only team owners and admins can remove members' }, 403);
  }

  const target = await c.env.DB.prepare(
    'SELECT id, role FROM organization_members WHERE org_id = ? AND user_id = ?',
  )
    .bind(orgId, targetUserId)
    .first<{ id: string; role: OrgRole }>();

  if (!target) {
    return c.json({ error: 'Member not found' }, 404);
  }
  if (target.role === 'owner') {
    return c.json({ error: 'The team owner cannot leave or be removed. Delete the team instead.' }, 400);
  }

  await c.env.DB.prepare('DELETE FROM organization_members WHERE id = ?').bind(target.id).run();
  return c.json({ ok: true });
});
