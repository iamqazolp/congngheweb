import * as Y from 'yjs';
import {
  maxRole,
  type ActivityLog,
  type AppNotification,
  type AuthProvider,
  type ChatMessage,
  type CustomTemplate,
  type DocumentComment,
  type DocumentPermission,
  type DocumentRecord,
  type DocumentSnapshot,
  type DocumentType,
  type Folder,
  type Organization,
  type OrganizationMember,
  type OrgRole,
  type Role,
  type RoomEvent,
  type ShareMode,
  type SystemRole,
  type UserPublic,
  type UserStats,
  type UserSummary,
} from '@collabstudio/shared';
import type { Env } from '../env';
import { generateId, toUint8Array } from './crypto';
import { computeShareUnlockProof } from './share';

// ---------------------------------------------------------------------------
// Raw D1 Row Shapes
// ---------------------------------------------------------------------------

export interface UserRow {
  id: string;
  email: string;
  username: string;
  display_name: string;
  password_hash: string;
  password_salt: string;
  avatar_color: string;
  bio: string;
  email_verified?: number;
  is_guest?: number;
  auth_provider?: AuthProvider;
  google_sub?: string | null;
  system_role?: SystemRole;
  is_suspended?: number;
  created_at: number;
  updated_at: number;
}

export interface FolderRow {
  id: string;
  owner_id: string;
  org_id?: string | null;
  name: string;
  color: string;
  parent_id: string | null;
  document_count?: number;
  created_at: number;
  updated_at: number;
}

export interface OrganizationRow {
  id: string;
  name: string;
  slug: string;
  description: string;
  avatar_color: string;
  owner_id: string;
  my_role?: OrgRole;
  member_count?: number;
  document_count?: number;
  created_at: number;
  updated_at: number;
}

export interface OrganizationMemberJoinedRow {
  id: string;
  org_id: string;
  user_id: string;
  role: OrgRole;
  invited_by: string | null;
  created_at: number;
  updated_at: number;
  user_username: string;
  user_email: string;
  user_display_name: string;
  user_avatar_color: string;
}

export interface DocumentRow {
  id: string;
  title: string;
  type: DocumentType;
  owner_id: string;
  org_id?: string | null;
  org_name?: string | null;
  folder_id: string | null;
  is_starred: number;
  share_mode: ShareMode;
  share_token: string | null;
  share_expires_at?: number | null;
  share_password_hash?: string | null;
  share_password_salt?: string | null;
  deleted_at: number | null;
  created_at: number;
  updated_at: number;
  last_opened_at: number;
  owner_username?: string;
  owner_email?: string;
  owner_display_name?: string;
  owner_avatar_color?: string;
  my_role?: Role | null;
  collaborator_count?: number;
}

export interface PermissionJoinedRow {
  id: string;
  document_id: string;
  user_id: string;
  role: Role;
  invited_by: string | null;
  created_at: number;
  updated_at: number;
  user_username: string;
  user_email: string;
  user_display_name: string;
  user_avatar_color: string;
}

export interface SnapshotJoinedRow {
  id: string;
  document_id: string;
  label: string;
  created_by: string;
  preview_summary: string;
  created_at: number;
  creator_username?: string;
  creator_email?: string;
  creator_display_name?: string;
  creator_avatar_color?: string;
}

export interface ChatJoinedRow {
  id: string;
  document_id: string;
  user_id: string;
  content: string;
  created_at: number;
  user_username: string;
  user_email: string;
  user_display_name: string;
  user_avatar_color: string;
}

export interface ActivityJoinedRow {
  id: string;
  user_id: string;
  document_id: string | null;
  action: string;
  metadata_json: string;
  created_at: number;
  document_title: string | null;
  document_type: DocumentType | null;
}

export interface CommentJoinedRow {
  id: string;
  document_id: string;
  user_id: string;
  parent_id: string | null;
  anchor_label: string | null;
  anchor_ref: string | null;
  content: string;
  resolved_at: number | null;
  resolved_by: string | null;
  created_at: number;
  updated_at: number;
  user_username: string;
  user_email: string;
  user_display_name: string;
  user_avatar_color: string;
}

export interface NotificationRow {
  id: string;
  user_id: string;
  type: string;
  title: string;
  body: string;
  link_url: string | null;
  is_read: number;
  created_at: number;
}

export interface CustomTemplateRow {
  id: string;
  owner_id: string;
  org_id: string | null;
  title: string;
  description: string;
  type: DocumentType;
  created_at: number;
  updated_at: number;
}

// ---------------------------------------------------------------------------
// Mappers
// ---------------------------------------------------------------------------

export function mapUserPublic(row: UserRow): UserPublic {
  return {
    id: row.id,
    email: row.email,
    username: row.username,
    displayName: row.display_name,
    avatarColor: row.avatar_color,
    bio: row.bio ?? '',
    emailVerified: Boolean(row.email_verified),
    isGuest: Boolean(row.is_guest),
    authProvider: (row.auth_provider as AuthProvider | undefined) ?? 'local',
    systemRole: (row.system_role as SystemRole | undefined) ?? 'user',
    isSuspended: Boolean(row.is_suspended),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapUserSummary(row: {
  id: string;
  username: string;
  email: string;
  display_name: string;
  avatar_color: string;
}): UserSummary {
  return {
    id: row.id,
    username: row.username,
    email: row.email,
    displayName: row.display_name,
    avatarColor: row.avatar_color,
  };
}

export function mapFolder(row: FolderRow): Folder {
  return {
    id: row.id,
    ownerId: row.owner_id,
    orgId: row.org_id ?? null,
    name: row.name,
    color: row.color,
    parentId: row.parent_id ?? null,
    ...(row.document_count !== undefined ? { documentCount: Number(row.document_count) } : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapOrganization(row: OrganizationRow): Organization {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    description: row.description ?? '',
    avatarColor: row.avatar_color,
    ownerId: row.owner_id,
    ...(row.my_role ? { role: row.my_role } : {}),
    ...(row.member_count !== undefined ? { memberCount: Number(row.member_count) } : {}),
    ...(row.document_count !== undefined ? { documentCount: Number(row.document_count) } : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapOrganizationMember(row: OrganizationMemberJoinedRow): OrganizationMember {
  return {
    id: row.id,
    orgId: row.org_id,
    userId: row.user_id,
    role: row.role,
    invitedBy: row.invited_by ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    user: {
      id: row.user_id,
      username: row.user_username,
      email: row.user_email,
      displayName: row.user_display_name,
      avatarColor: row.user_avatar_color,
    },
  };
}

export function mapDocument(row: DocumentRow, options?: { role?: Role; includeShareToken?: boolean }): DocumentRecord {
  const effectiveRole = options?.role ?? row.my_role ?? undefined;
  const canSeeShareToken =
    options?.includeShareToken !== undefined
      ? options.includeShareToken
      : effectiveRole === 'owner';

  const doc: DocumentRecord = {
    id: row.id,
    title: row.title,
    type: row.type,
    ownerId: row.owner_id,
    orgId: row.org_id ?? null,
    orgName: row.org_name ?? null,
    folderId: row.folder_id ?? null,
    isStarred: Boolean(row.is_starred),
    shareMode: row.share_mode,
    shareToken: canSeeShareToken ? (row.share_token ?? null) : null,
    shareExpiresAt: canSeeShareToken ? (row.share_expires_at ?? null) : null,
    shareHasPassword: Boolean(row.share_password_hash),
    deletedAt: row.deleted_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastOpenedAt: row.last_opened_at,
  };

  if (effectiveRole) {
    doc.role = effectiveRole;
  }

  if (row.owner_username && row.owner_email && row.owner_display_name && row.owner_avatar_color) {
    doc.owner = {
      id: row.owner_id,
      username: row.owner_username,
      email: row.owner_email,
      displayName: row.owner_display_name,
      avatarColor: row.owner_avatar_color,
    };
  }

  if (row.collaborator_count !== undefined) {
    doc.collaboratorCount = Number(row.collaborator_count);
  }

  return doc;
}

export function mapPermission(row: PermissionJoinedRow): DocumentPermission {
  return {
    id: row.id,
    documentId: row.document_id,
    userId: row.user_id,
    role: row.role,
    invitedBy: row.invited_by ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    user: {
      id: row.user_id,
      username: row.user_username,
      email: row.user_email,
      displayName: row.user_display_name,
      avatarColor: row.user_avatar_color,
    },
  };
}

export function mapSnapshot(row: SnapshotJoinedRow): DocumentSnapshot {
  const snap: DocumentSnapshot = {
    id: row.id,
    documentId: row.document_id,
    label: row.label,
    createdBy: row.created_by,
    previewSummary: row.preview_summary ?? '',
    createdAt: row.created_at,
  };
  if (
    row.creator_username &&
    row.creator_email &&
    row.creator_display_name &&
    row.creator_avatar_color
  ) {
    snap.createdByUser = {
      id: row.created_by,
      username: row.creator_username,
      email: row.creator_email,
      displayName: row.creator_display_name,
      avatarColor: row.creator_avatar_color,
    };
  }
  return snap;
}

export function mapChatMessage(row: ChatJoinedRow): ChatMessage {
  return {
    id: row.id,
    documentId: row.document_id,
    userId: row.user_id,
    content: row.content,
    createdAt: row.created_at,
    user: {
      id: row.user_id,
      username: row.user_username,
      email: row.user_email,
      displayName: row.user_display_name,
      avatarColor: row.user_avatar_color,
    },
  };
}

export function mapActivityLog(row: ActivityJoinedRow): ActivityLog {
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
    documentId: row.document_id ?? null,
    action: row.action,
    metadata,
    createdAt: row.created_at,
    documentTitle: row.document_title ?? null,
    documentType: row.document_type ?? null,
  };
}

export function mapComment(row: CommentJoinedRow): DocumentComment {
  return {
    id: row.id,
    documentId: row.document_id,
    userId: row.user_id,
    parentId: row.parent_id ?? null,
    anchorLabel: row.anchor_label ?? null,
    anchorRef: row.anchor_ref ?? null,
    content: row.content,
    resolvedAt: row.resolved_at ?? null,
    resolvedBy: row.resolved_by ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    user: {
      id: row.user_id,
      username: row.user_username,
      email: row.user_email,
      displayName: row.user_display_name,
      avatarColor: row.user_avatar_color,
    },
  };
}

export function mapNotification(row: NotificationRow): AppNotification {
  return {
    id: row.id,
    userId: row.user_id,
    type: row.type,
    title: row.title,
    body: row.body ?? '',
    linkUrl: row.link_url ?? null,
    isRead: Boolean(row.is_read),
    createdAt: row.created_at,
  };
}

export function mapCustomTemplate(row: CustomTemplateRow): CustomTemplate {
  return {
    id: row.id,
    ownerId: row.owner_id,
    orgId: row.org_id ?? null,
    title: row.title,
    description: row.description ?? '',
    type: row.type,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function createNotification(
  db: D1Database,
  params: {
    userId: string;
    type: string;
    title: string;
    body?: string;
    linkUrl?: string | null;
  },
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO notifications (id, user_id, type, title, body, link_url, is_read, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, ?)`,
    )
    .bind(
      generateId(),
      params.userId,
      params.type,
      params.title,
      params.body ?? '',
      params.linkUrl ?? null,
      Date.now(),
    )
    .run();
}

export async function notifyMentionedUsers(
  db: D1Database,
  params: {
    text: string;
    senderId: string;
    senderName: string;
    documentId: string;
    documentTitle: string;
    context: 'chat' | 'comment';
  },
): Promise<void> {
  const matches = Array.from(params.text.matchAll(/@([a-zA-Z0-9._-]{3,32})/g)).map((m) =>
    m[1].toLowerCase(),
  );
  const uniqueUsernames = Array.from(new Set(matches)).slice(0, 8);
  if (uniqueUsernames.length === 0) return;

  for (const uname of uniqueUsernames) {
    const target = await db
      .prepare('SELECT id FROM users WHERE username = ? COLLATE NOCASE AND is_guest = 0 LIMIT 1')
      .bind(uname)
      .first<{ id: string }>();
    if (!target || target.id === params.senderId) continue;
    await createNotification(db, {
      userId: target.id,
      type: params.context === 'chat' ? 'mention.chat' : 'mention.comment',
      title: `${params.senderName} mentioned you in "${params.documentTitle}"`,
      body: params.text.slice(0, 140),
      linkUrl: `/doc/${encodeURIComponent(params.documentId)}`,
    });
  }
}

// ---------------------------------------------------------------------------
// Shared DB Queries
// ---------------------------------------------------------------------------

export async function getUserStats(db: D1Database, userId: string): Promise<UserStats> {
  const [owned, shared, starred, folders, trash] = await db.batch([
    db
      .prepare('SELECT COUNT(*) AS count FROM documents WHERE owner_id = ? AND deleted_at IS NULL')
      .bind(userId),
    db
      .prepare(
        `SELECT COUNT(*) AS count
         FROM document_permissions dp
         JOIN documents d ON d.id = dp.document_id
         WHERE dp.user_id = ? AND d.owner_id != ? AND d.deleted_at IS NULL`,
      )
      .bind(userId, userId),
    db
      .prepare(
        `SELECT COUNT(*) AS count
         FROM documents d
         LEFT JOIN document_permissions dp ON dp.document_id = d.id AND dp.user_id = ?
         WHERE d.is_starred = 1 AND d.deleted_at IS NULL
           AND (d.owner_id = ? OR dp.user_id IS NOT NULL)`,
      )
      .bind(userId, userId),
    db.prepare('SELECT COUNT(*) AS count FROM folders WHERE owner_id = ?').bind(userId),
    db
      .prepare(
        'SELECT COUNT(*) AS count FROM documents WHERE owner_id = ? AND deleted_at IS NOT NULL',
      )
      .bind(userId),
  ]);

  const countOf = (res: D1Result) => {
    const row = res.results?.[0] as { count?: number } | undefined;
    return Number(row?.count ?? 0);
  };

  return {
    ownedDocuments: countOf(owned),
    sharedDocuments: countOf(shared),
    starredDocuments: countOf(starred),
    folderCount: countOf(folders),
    trashCount: countOf(trash),
  };
}

export async function logActivity(
  db: D1Database,
  params: {
    userId: string;
    documentId?: string | null;
    action: string;
    metadata?: Record<string, unknown>;
  },
): Promise<void> {
  try {
    await db
      .prepare(
        `INSERT INTO activity_logs (id, user_id, document_id, action, metadata_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        generateId(),
        params.userId,
        params.documentId ?? null,
        params.action,
        JSON.stringify(params.metadata ?? {}),
        Date.now(),
      )
      .run();
  } catch (err) {
    console.error('[activity:error]', err);
  }
}

export async function getOrgMembership(
  db: D1Database,
  orgId: string,
  userId: string,
): Promise<{ role: OrgRole } | null> {
  const row = await db
    .prepare('SELECT role FROM organization_members WHERE org_id = ? AND user_id = ?')
    .bind(orgId, userId)
    .first<{ role: OrgRole }>();
  return row ?? null;
}

export interface DocumentAccessResult {
  document: DocumentRow;
  role: Role;
  owner: UserSummary;
  grantedByShareToken: boolean;
}

/**
 * Resolves the caller's effective role. A password-protected share link grants nothing
 * unless `shareUnlockProof` matches, so callers that forget to pass it fail closed.
 */
export async function resolveDocumentAccess(
  db: D1Database,
  documentId: string,
  userId: string | null,
  options?: {
    shareToken?: string | null;
    shareUnlockProof?: string | null;
    includeDeleted?: boolean;
  },
): Promise<DocumentAccessResult | null> {
  const row = await db
    .prepare(
      `SELECT d.*,
              o.name AS org_name,
              u.username AS owner_username,
              u.email AS owner_email,
              u.display_name AS owner_display_name,
              u.avatar_color AS owner_avatar_color,
              (SELECT COUNT(*) FROM document_permissions dp WHERE dp.document_id = d.id) AS collaborator_count
       FROM documents d
       JOIN users u ON u.id = d.owner_id
       LEFT JOIN organizations o ON o.id = d.org_id
       WHERE d.id = ?`,
    )
    .bind(documentId)
    .first<DocumentRow>();

  if (!row) return null;
  if (row.deleted_at !== null && !options?.includeDeleted) return null;

  let permRole: Role | null = null;
  if (userId) {
    if (row.owner_id === userId) {
      permRole = 'owner';
    } else {
      const perm = await db
        .prepare('SELECT role FROM document_permissions WHERE document_id = ? AND user_id = ?')
        .bind(documentId, userId)
        .first<{ role: Role }>();
      permRole = perm?.role ?? null;

      if (row.org_id) {
        const orgMember = await getOrgMembership(db, row.org_id, userId);
        if (orgMember) {
          permRole = maxRole(permRole, 'editor');
        }
      }
    }
  }

  let shareRole: Role | null = null;
  const shareToken = options?.shareToken?.trim();
  const shareExpired =
    row.share_expires_at !== null &&
    row.share_expires_at !== undefined &&
    row.share_expires_at < Date.now();
  if (
    row.deleted_at === null &&
    !shareExpired &&
    shareToken &&
    row.share_token &&
    shareToken === row.share_token &&
    row.share_mode !== 'off'
  ) {
    const unlocked =
      !row.share_password_hash ||
      options?.shareUnlockProof === (await computeShareUnlockProof(row.id, row.share_password_hash));
    if (unlocked) shareRole = row.share_mode;
  }

  const effectiveRole = maxRole(permRole, shareRole);
  if (!effectiveRole) return null;

  const owner: UserSummary = {
    id: row.owner_id,
    username: row.owner_username ?? '',
    email: row.owner_email ?? '',
    displayName: row.owner_display_name ?? 'Owner',
    avatarColor: row.owner_avatar_color ?? '#1D4ED8',
  };

  return {
    document: row,
    role: effectiveRole,
    owner,
    grantedByShareToken: shareRole !== null && (!permRole || shareRole === effectiveRole),
  };
}

/** True when the link is live but its password has not been entered; only used to word the error. */
export async function isShareLinkLocked(
  db: D1Database,
  documentId: string,
  shareToken: string | null,
): Promise<boolean> {
  if (!shareToken) return false;
  const row = await db
    .prepare(
      `SELECT share_expires_at FROM documents
       WHERE id = ? AND share_token = ? AND share_mode != 'off'
         AND share_password_hash IS NOT NULL AND deleted_at IS NULL`,
    )
    .bind(documentId, shareToken.trim())
    .first<{ share_expires_at: number | null }>();
  return row !== null && (!row.share_expires_at || row.share_expires_at >= Date.now());
}

export async function getDocumentCollaborators(
  db: D1Database,
  documentId: string,
): Promise<DocumentPermission[]> {
  const { results } = await db
    .prepare(
      `SELECT dp.id, dp.document_id, dp.user_id, dp.role, dp.invited_by, dp.created_at, dp.updated_at,
              u.username AS user_username,
              u.email AS user_email,
              u.display_name AS user_display_name,
              u.avatar_color AS user_avatar_color
       FROM document_permissions dp
       JOIN users u ON u.id = dp.user_id
       WHERE dp.document_id = ?
       ORDER BY CASE dp.role
         WHEN 'owner' THEN 1
         WHEN 'editor' THEN 2
         WHEN 'commenter' THEN 3
         ELSE 4
       END, dp.created_at ASC`,
    )
    .bind(documentId)
    .all<PermissionJoinedRow>();

  return (results ?? []).map(mapPermission);
}

// ---------------------------------------------------------------------------
// Yjs Helpers & Durable Object RPC
// ---------------------------------------------------------------------------

export function summarizeYjsState(bytes: Uint8Array, type: DocumentType): string {
  if (bytes.byteLength === 0) {
    if (type === 'pptx') return 'Empty deck';
    if (type === 'whiteboard') return 'Empty canvas';
    return 'Empty document';
  }

  try {
    const ydoc = new Y.Doc();
    Y.applyUpdate(ydoc, bytes, 'preview');

    if (type === 'doc') {
      const fragment = ydoc.getXmlFragment('default');
      const rawText = fragment.toString().replace(/<[^>]+>/g, ' ').trim();
      const words = rawText ? rawText.split(/\s+/).filter(Boolean).length : 0;
      return words === 1 ? '1 word' : `${words} words`;
    }

    if (type === 'pptx') {
      const slides = ydoc.getArray('slides');
      const count = slides.length;
      return count === 1 ? '1 slide' : `${count} slides`;
    }

    if (type === 'whiteboard') {
      const elements = ydoc.getMap('elements');
      const count = elements.size;
      return count === 1 ? '1 object' : `${count} objects`;
    }
  } catch {
    // Fall back to byte size if unable to inspect
  }

  return `${bytes.byteLength} bytes`;
}

function getRoomStub(env: Env, documentId: string): DurableObjectStub {
  return env.COLLAB_ROOM.get(env.COLLAB_ROOM.idFromName(documentId));
}

export async function fetchRoomState(env: Env, documentId: string): Promise<Uint8Array> {
  const stub = getRoomStub(env, documentId);
  const res = await stub.fetch('https://collab-room/internal/state', { method: 'GET' });
  if (!res.ok) {
    throw new Error(`Failed to fetch room state: ${res.status}`);
  }
  return new Uint8Array(await res.arrayBuffer());
}

export async function seedRoomState(
  env: Env,
  documentId: string,
  state: Uint8Array,
): Promise<void> {
  const stub = getRoomStub(env, documentId);
  const res = await stub.fetch('https://collab-room/internal/seed', {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream' },
    body: state,
  });
  if (!res.ok) {
    throw new Error(`Failed to seed room state: ${res.status}`);
  }
}

export async function restoreRoomState(
  env: Env,
  documentId: string,
  payload: {
    stateBase64: string;
    snapshotId: string;
    label: string;
    restoredBy: string;
    restoredByName: string;
  },
): Promise<void> {
  const stub = getRoomStub(env, documentId);
  const res = await stub.fetch('https://collab-room/internal/restore', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error(`Failed to restore room state: ${res.status}`);
  }
}

/**
 * Erase the live content of permanently deleted documents and disconnect anyone still editing.
 * Call after the D1 rows are gone so nobody can reconnect in between.
 */
export async function destroyRooms(env: Env, documentIds: string[]): Promise<void> {
  const results = await Promise.allSettled(
    documentIds.map(async (documentId) => {
      const res = await getRoomStub(env, documentId).fetch('https://collab-room/internal/destroy', {
        method: 'POST',
      });
      // 410 means the room was already erased
      if (!res.ok && res.status !== 410) throw new Error(`status ${res.status}`);
    }),
  );
  results.forEach((result, i) => {
    if (result.status === 'rejected') {
      console.error('[room:destroy:error]', documentIds[i], result.reason);
    }
  });
}

export function getFileStub(env: Env, fileId: string): DurableObjectStub {
  return env.FILE_STORE.get(env.FILE_STORE.idFromName(fileId));
}

/** Copy every attached file to another document. Throws when a file could not be copied. */
export async function copyDocumentFiles(
  env: Env,
  sourceId: string,
  targetId: string,
  userId: string,
): Promise<void> {
  const { results } = await env.DB.prepare(
    'SELECT id, name, size, created_at FROM document_files WHERE document_id = ?',
  )
    .bind(sourceId)
    .all<{ id: string; name: string; size: number; created_at: number }>();

  const copies = (results ?? []).map((file) => ({ ...file, newId: generateId() }));
  try {
    for (const file of copies) {
      const source = await getFileStub(env, file.id).fetch('https://file-store/');
      if (!source.ok || !source.body) throw new Error(`File ${file.id} is missing`);
      const stored = await getFileStub(env, file.newId).fetch('https://file-store/', {
        method: 'PUT',
        body: source.body,
      });
      const { size } = stored.ok ? ((await stored.json()) as { size: number }) : { size: -1 };
      if (size !== file.size) throw new Error(`File ${file.id} was not copied completely`);
    }
    if (copies.length > 0) {
      await env.DB.batch(
        copies.map((file) =>
          env.DB.prepare(
            'INSERT INTO document_files (id, document_id, uploaded_by, name, size, created_at) VALUES (?, ?, ?, ?, ?, ?)',
          ).bind(file.newId, targetId, userId, file.name, file.size, file.created_at),
        ),
      );
    }
  } catch (err) {
    await destroyFiles(
      env,
      copies.map((file) => file.newId),
    );
    throw err;
  }
}

export async function destroyFiles(env: Env, fileIds: string[]): Promise<void> {
  const results = await Promise.allSettled(
    fileIds.map((id) => getFileStub(env, id).fetch('https://file-store/', { method: 'DELETE' })),
  );
  results.forEach((result, i) => {
    if (result.status === 'rejected') {
      console.error('[file:destroy:error]', fileIds[i], result.reason);
    }
  });
}

/**
 * Permanently delete documents with everything stored outside D1: live content and files.
 * Pass every document of one owner with `{ ownerId }`, or a single one with `{ documentId }`.
 * `deleteRows` must remove the D1 rows; ids are read first because the delete cascades.
 */
export async function deleteDocumentsWithContent(
  env: Env,
  target: { documentId: string } | { ownerId: string },
  deleteRows: () => Promise<unknown>,
): Promise<void> {
  const [column, value] =
    'documentId' in target ? ['id', target.documentId] : ['owner_id', target.ownerId];
  const [docs, files] = await Promise.all([
    env.DB.prepare(`SELECT id FROM documents WHERE ${column} = ?`).bind(value).all<{ id: string }>(),
    env.DB.prepare(
      `SELECT f.id FROM document_files f JOIN documents d ON d.id = f.document_id WHERE d.${column} = ?`,
    )
      .bind(value)
      .all<{ id: string }>(),
  ]);
  await deleteRows();
  await Promise.all([
    destroyRooms(env, (docs.results ?? []).map((d) => d.id)),
    destroyFiles(env, (files.results ?? []).map((f) => f.id)),
  ]);
}

/**
 * Delete an account at its owner's request.
 *
 * Everything that belongs only to this person is erased. What they wrote in other people's
 * documents (chat, comments, saved versions) is shared content, so the users row stays as an
 * anonymous "Deleted user" and those conversations keep their order and meaning.
 */
export async function eraseUserAccount(env: Env, userId: string): Promise<void> {
  const db = env.DB;
  const shared = await db
    .prepare(
      `SELECT id FROM documents
       WHERE owner_id != ?1 AND deleted_at IS NULL
         AND (id IN (SELECT document_id FROM document_permissions WHERE user_id = ?1)
           OR org_id IN (SELECT org_id FROM organization_members WHERE user_id = ?1))`,
    )
    .bind(userId)
    .all<{ id: string }>();

  const now = Date.now();
  const byUser = (sql: string) => db.prepare(sql).bind(userId);
  const deleteRows = () => db.batch([
    byUser('DELETE FROM sessions WHERE user_id = ?'),
    byUser('DELETE FROM documents WHERE owner_id = ?'),
    byUser('DELETE FROM folders WHERE owner_id = ?'),
    byUser('DELETE FROM custom_templates WHERE owner_id = ?'),
    byUser('DELETE FROM organizations WHERE owner_id = ?'),
    byUser('DELETE FROM organization_members WHERE user_id = ?'),
    byUser('DELETE FROM document_permissions WHERE user_id = ?'),
    byUser('DELETE FROM notifications WHERE user_id = ?'),
    byUser('DELETE FROM activity_logs WHERE user_id = ?'),
    byUser('DELETE FROM email_verification_tokens WHERE user_id = ?'),
    byUser('DELETE FROM password_reset_tokens WHERE user_id = ?'),
    db
      .prepare(
        `UPDATE users
         SET email = ?, username = ?, display_name = 'Deleted user', bio = '',
             avatar_color = '#64748B', password_hash = '', password_salt = '', google_sub = NULL,
             email_verified = 0, is_guest = 1, is_suspended = 1, updated_at = ?
         WHERE id = ?`,
      )
      .bind(`deleted-${userId}@deleted.invalid`, `deleted-${userId}`, now, userId),
  ]);

  await deleteDocumentsWithContent(env, { ownerId: userId }, deleteRows);
  await Promise.all(
    (shared.results ?? []).map((d) =>
      broadcastRoomEvent(env, d.id, { type: 'role_changed', userId, role: null, timestamp: now }),
    ),
  );
}

export async function broadcastRoomEvent(
  env: Env,
  documentId: string,
  event: RoomEvent,
): Promise<void> {
  try {
    const stub = getRoomStub(env, documentId);
    await stub.fetch('https://collab-room/internal/broadcast', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(event),
    });
  } catch (err) {
    console.error('[room:broadcast:error]', err);
  }
}

export { toUint8Array };
