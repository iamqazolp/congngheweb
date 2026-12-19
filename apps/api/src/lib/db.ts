import * as Y from 'yjs';
import {
  maxRole,
  type ActivityLog,
  type ChatMessage,
  type DocumentPermission,
  type DocumentRecord,
  type DocumentSnapshot,
  type DocumentType,
  type Folder,
  type Role,
  type RoomEvent,
  type ShareMode,
  type UserPublic,
  type UserStats,
  type UserSummary,
} from '@collabstudio/shared';
import type { Env } from '../env';
import { generateId, toUint8Array } from './crypto';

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
  created_at: number;
  updated_at: number;
}

export interface FolderRow {
  id: string;
  owner_id: string;
  name: string;
  color: string;
  parent_id: string | null;
  document_count?: number;
  created_at: number;
  updated_at: number;
}

export interface DocumentRow {
  id: string;
  title: string;
  type: DocumentType;
  owner_id: string;
  folder_id: string | null;
  is_starred: number;
  share_mode: ShareMode;
  share_token: string | null;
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
    name: row.name,
    color: row.color,
    parentId: row.parent_id ?? null,
    ...(row.document_count !== undefined ? { documentCount: Number(row.document_count) } : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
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
    folderId: row.folder_id ?? null,
    isStarred: Boolean(row.is_starred),
    shareMode: row.share_mode,
    shareToken: canSeeShareToken ? (row.share_token ?? null) : null,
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

export interface DocumentAccessResult {
  document: DocumentRow;
  role: Role;
  owner: UserSummary;
  grantedByShareToken: boolean;
}

export async function resolveDocumentAccess(
  db: D1Database,
  documentId: string,
  userId: string | null,
  options?: { shareToken?: string | null; includeDeleted?: boolean },
): Promise<DocumentAccessResult | null> {
  const row = await db
    .prepare(
      `SELECT d.*,
              u.username AS owner_username,
              u.email AS owner_email,
              u.display_name AS owner_display_name,
              u.avatar_color AS owner_avatar_color,
              (SELECT COUNT(*) FROM document_permissions dp WHERE dp.document_id = d.id) AS collaborator_count
       FROM documents d
       JOIN users u ON u.id = d.owner_id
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
    }
  }

  let shareRole: Role | null = null;
  const shareToken = options?.shareToken?.trim();
  if (
    row.deleted_at === null &&
    shareToken &&
    row.share_token &&
    shareToken === row.share_token &&
    row.share_mode !== 'off'
  ) {
    shareRole = row.share_mode;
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
