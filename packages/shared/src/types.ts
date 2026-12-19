import { z } from 'zod';

// ---------------------------------------------------------------------------
// Core Enums & Constants
// ---------------------------------------------------------------------------

export const DocumentTypeSchema = z.enum(['doc', 'pptx', 'whiteboard']);
export type DocumentType = z.infer<typeof DocumentTypeSchema>;

export const RoleSchema = z.enum(['owner', 'editor', 'commenter', 'viewer']);
export type Role = z.infer<typeof RoleSchema>;

export const ShareModeSchema = z.enum(['off', 'viewer', 'editor']);
export type ShareMode = z.infer<typeof ShareModeSchema>;

export const DocumentScopeSchema = z.enum([
  'all',
  'owned',
  'shared',
  'recent',
  'starred',
  'trash',
]);
export type DocumentScope = z.infer<typeof DocumentScopeSchema>;

export const AVATAR_COLORS = [
  '#1D4ED8', // Cobalt
  '#0F766E', // Teal
  '#C2410C', // Vermilion
  '#15803D', // Forest
  '#B45309', // Amber
  '#BE123C', // Crimson
  '#334155', // Slate
  '#0369A1', // Cerulean
] as const;

export const FOLDER_COLORS = [
  '#1D4ED8',
  '#0F766E',
  '#C2410C',
  '#15803D',
  '#B45309',
  '#475569',
] as const;

// ---------------------------------------------------------------------------
// Entity Types (all timestamps are INTEGER epoch milliseconds)
// ---------------------------------------------------------------------------

export const UserPublicSchema = z.object({
  id: z.string(),
  email: z.string().email(),
  username: z.string(),
  displayName: z.string(),
  avatarColor: z.string(),
  bio: z.string().default(''),
  createdAt: z.number(),
  updatedAt: z.number(),
});
export type UserPublic = z.infer<typeof UserPublicSchema>;

export const UserSummarySchema = z.object({
  id: z.string(),
  username: z.string(),
  email: z.string().email(),
  displayName: z.string(),
  avatarColor: z.string(),
});
export type UserSummary = z.infer<typeof UserSummarySchema>;

export const UserStatsSchema = z.object({
  ownedDocuments: z.number(),
  sharedDocuments: z.number(),
  starredDocuments: z.number(),
  folderCount: z.number(),
  trashCount: z.number(),
});
export type UserStats = z.infer<typeof UserStatsSchema>;

export const SessionSchema = z.object({
  id: z.string(),
  userId: z.string(),
  expiresAt: z.number(),
  createdAt: z.number(),
});
export type Session = z.infer<typeof SessionSchema>;

export const FolderSchema = z.object({
  id: z.string(),
  ownerId: z.string(),
  name: z.string(),
  color: z.string(),
  parentId: z.string().nullable(),
  documentCount: z.number().optional(),
  createdAt: z.number(),
  updatedAt: z.number(),
});
export type Folder = z.infer<typeof FolderSchema>;

export const DocumentSchema = z.object({
  id: z.string(),
  title: z.string(),
  type: DocumentTypeSchema,
  ownerId: z.string(),
  folderId: z.string().nullable(),
  isStarred: z.boolean(),
  shareMode: ShareModeSchema,
  shareToken: z.string().nullable(),
  deletedAt: z.number().nullable(),
  createdAt: z.number(),
  updatedAt: z.number(),
  lastOpenedAt: z.number(),
  role: RoleSchema.optional(),
  owner: UserSummarySchema.optional(),
  collaboratorCount: z.number().optional(),
});
export type DocumentRecord = z.infer<typeof DocumentSchema>;

export const PermissionSchema = z.object({
  id: z.string(),
  documentId: z.string(),
  userId: z.string(),
  role: RoleSchema,
  invitedBy: z.string().nullable(),
  createdAt: z.number(),
  updatedAt: z.number(),
  user: UserSummarySchema,
});
export type DocumentPermission = z.infer<typeof PermissionSchema>;

export const ShareLinkInfoSchema = z.object({
  documentId: z.string(),
  title: z.string(),
  type: DocumentTypeSchema,
  shareMode: ShareModeSchema,
  effectiveRole: RoleSchema,
  owner: UserSummarySchema,
  updatedAt: z.number(),
});
export type ShareLinkInfo = z.infer<typeof ShareLinkInfoSchema>;

export const SnapshotSchema = z.object({
  id: z.string(),
  documentId: z.string(),
  label: z.string(),
  createdBy: z.string(),
  createdByUser: UserSummarySchema.optional(),
  previewSummary: z.string(),
  createdAt: z.number(),
});
export type DocumentSnapshot = z.infer<typeof SnapshotSchema>;

export const ChatMessageSchema = z.object({
  id: z.string(),
  documentId: z.string(),
  userId: z.string(),
  content: z.string(),
  createdAt: z.number(),
  user: UserSummarySchema,
});
export type ChatMessage = z.infer<typeof ChatMessageSchema>;

export const ActivityLogSchema = z.object({
  id: z.string(),
  userId: z.string(),
  documentId: z.string().nullable(),
  action: z.string(),
  metadata: z.record(z.unknown()),
  createdAt: z.number(),
  documentTitle: z.string().nullable().optional(),
  documentType: DocumentTypeSchema.nullable().optional(),
});
export type ActivityLog = z.infer<typeof ActivityLogSchema>;

// ---------------------------------------------------------------------------
// API Request Schemas
// ---------------------------------------------------------------------------

export const RegisterRequestSchema = z.object({
  email: z.string().trim().email('Enter a valid email address'),
  username: z
    .string()
    .trim()
    .min(3, 'Username must be at least 3 characters')
    .max(32, 'Username must be at most 32 characters')
    .regex(/^[a-zA-Z0-9._-]+$/, 'Only letters, numbers, dots, hyphens, and underscores allowed'),
  displayName: z
    .string()
    .trim()
    .min(1, 'Display name is required')
    .max(64, 'Display name must be at most 64 characters'),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128, 'Password must be at most 128 characters'),
});
export type RegisterRequest = z.infer<typeof RegisterRequestSchema>;

export const LoginRequestSchema = z.object({
  emailOrUsername: z.string().trim().min(1, 'Email or username is required'),
  password: z.string().min(1, 'Password is required'),
});
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const UpdateProfileRequestSchema = z.object({
  displayName: z.string().trim().min(1).max(64).optional(),
  bio: z.string().trim().max(280).optional(),
  avatarColor: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, 'Invalid hex color')
    .optional(),
  currentPassword: z.string().min(1).optional(),
  newPassword: z.string().min(8).max(128).optional(),
});
export type UpdateProfileRequest = z.infer<typeof UpdateProfileRequestSchema>;

export const CreateFolderRequestSchema = z.object({
  name: z.string().trim().min(1, 'Folder name is required').max(64),
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .optional(),
  parentId: z.string().nullable().optional(),
});
export type CreateFolderRequest = z.infer<typeof CreateFolderRequestSchema>;

export const UpdateFolderRequestSchema = z.object({
  name: z.string().trim().min(1).max(64).optional(),
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .optional(),
});
export type UpdateFolderRequest = z.infer<typeof UpdateFolderRequestSchema>;

export const CreateDocumentRequestSchema = z.object({
  title: z.string().trim().min(1, 'Title is required').max(120),
  type: DocumentTypeSchema,
  folderId: z.string().nullable().optional(),
  template: z.string().optional(),
});
export type CreateDocumentRequest = z.infer<typeof CreateDocumentRequestSchema>;

export const UpdateDocumentRequestSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  folderId: z.string().nullable().optional(),
  isStarred: z.boolean().optional(),
});
export type UpdateDocumentRequest = z.infer<typeof UpdateDocumentRequestSchema>;

export const InvitePermissionRequestSchema = z.object({
  emailOrUsername: z.string().trim().min(1, 'Email or username is required'),
  role: z.enum(['editor', 'commenter', 'viewer']),
});
export type InvitePermissionRequest = z.infer<typeof InvitePermissionRequestSchema>;

export const UpdatePermissionRequestSchema = z.object({
  role: z.enum(['editor', 'commenter', 'viewer']),
});
export type UpdatePermissionRequest = z.infer<typeof UpdatePermissionRequestSchema>;

export const TransferOwnershipRequestSchema = z.object({
  targetUserId: z.string().min(1),
});
export type TransferOwnershipRequest = z.infer<typeof TransferOwnershipRequestSchema>;

export const UpdateShareLinkRequestSchema = z.object({
  shareMode: ShareModeSchema,
  regenerate: z.boolean().optional(),
});
export type UpdateShareLinkRequest = z.infer<typeof UpdateShareLinkRequestSchema>;

export const CreateSnapshotRequestSchema = z.object({
  label: z.string().trim().max(80).optional(),
});
export type CreateSnapshotRequest = z.infer<typeof CreateSnapshotRequestSchema>;

export const CreateChatMessageRequestSchema = z.object({
  content: z.string().trim().min(1, 'Message cannot be empty').max(2000),
});
export type CreateChatMessageRequest = z.infer<typeof CreateChatMessageRequestSchema>;

// ---------------------------------------------------------------------------
// API Response Envelopes
// ---------------------------------------------------------------------------

export interface AuthResponse {
  token: string;
  user: UserPublic;
  stats: UserStats;
}

export interface MeResponse {
  user: UserPublic;
  stats: UserStats;
}

export interface DocumentDetailResponse {
  document: DocumentRecord;
  role: Role;
  owner: UserSummary;
  collaborators: DocumentPermission[];
}

export interface ApiErrorPayload {
  error: string;
  code?: string;
  details?: unknown;
}
