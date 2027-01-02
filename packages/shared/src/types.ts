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

export const AuthProviderSchema = z.enum(['local', 'google', 'guest']);
export type AuthProvider = z.infer<typeof AuthProviderSchema>;

export const OrgRoleSchema = z.enum(['owner', 'admin', 'member']);
export type OrgRole = z.infer<typeof OrgRoleSchema>;

export const SystemRoleSchema = z.enum(['user', 'admin']);
export type SystemRole = z.infer<typeof SystemRoleSchema>;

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
  emailVerified: z.boolean().default(false),
  isGuest: z.boolean().default(false),
  authProvider: AuthProviderSchema.default('local'),
  systemRole: SystemRoleSchema.default('user'),
  isSuspended: z.boolean().default(false),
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
  orgId: z.string().nullable().optional(),
  name: z.string(),
  color: z.string(),
  parentId: z.string().nullable(),
  documentCount: z.number().optional(),
  createdAt: z.number(),
  updatedAt: z.number(),
});
export type Folder = z.infer<typeof FolderSchema>;

export const OrganizationSchema = z.object({
  id: z.string(),
  name: z.string(),
  slug: z.string(),
  description: z.string().default(''),
  avatarColor: z.string(),
  ownerId: z.string(),
  role: OrgRoleSchema.optional(),
  memberCount: z.number().optional(),
  documentCount: z.number().optional(),
  createdAt: z.number(),
  updatedAt: z.number(),
});
export type Organization = z.infer<typeof OrganizationSchema>;

export const OrganizationMemberSchema = z.object({
  id: z.string(),
  orgId: z.string(),
  userId: z.string(),
  role: OrgRoleSchema,
  invitedBy: z.string().nullable(),
  createdAt: z.number(),
  updatedAt: z.number(),
  user: UserSummarySchema,
});
export type OrganizationMember = z.infer<typeof OrganizationMemberSchema>;

export const DocumentSchema = z.object({
  id: z.string(),
  title: z.string(),
  type: DocumentTypeSchema,
  ownerId: z.string(),
  orgId: z.string().nullable().optional(),
  orgName: z.string().nullable().optional(),
  folderId: z.string().nullable(),
  isStarred: z.boolean(),
  shareMode: ShareModeSchema,
  shareToken: z.string().nullable(),
  shareExpiresAt: z.number().nullable().optional(),
  shareHasPassword: z.boolean().optional(),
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
  requiresPassword: z.boolean().optional(),
  expiresAt: z.number().nullable().optional(),
});
export type ShareLinkInfo = z.infer<typeof ShareLinkInfoSchema>;

export const DocumentCommentSchema = z.object({
  id: z.string(),
  documentId: z.string(),
  userId: z.string(),
  parentId: z.string().nullable(),
  anchorLabel: z.string().nullable(),
  anchorRef: z.string().nullable(),
  content: z.string(),
  resolvedAt: z.number().nullable(),
  resolvedBy: z.string().nullable(),
  createdAt: z.number(),
  updatedAt: z.number(),
  user: UserSummarySchema,
});
export type DocumentComment = z.infer<typeof DocumentCommentSchema>;

/** Largest single file that can be attached to a document. */
export const MAX_FILE_BYTES = 25 * 1024 * 1024;
/** Total size of all files attached to one document. */
export const MAX_DOCUMENT_FILES_BYTES = 250 * 1024 * 1024;

export const DocumentFileSchema = z.object({
  id: z.string(),
  documentId: z.string(),
  name: z.string(),
  size: z.number(),
  uploadedBy: z.string().nullable(),
  uploaderName: z.string(),
  createdAt: z.number(),
});
export type DocumentFile = z.infer<typeof DocumentFileSchema>;

export const NotificationSchema = z.object({
  id: z.string(),
  userId: z.string(),
  type: z.string(),
  title: z.string(),
  body: z.string(),
  linkUrl: z.string().nullable(),
  isRead: z.boolean(),
  createdAt: z.number(),
});
export type AppNotification = z.infer<typeof NotificationSchema>;

export const ActiveSessionInfoSchema = z.object({
  id: z.string(),
  userAgent: z.string(),
  deviceLabel: z.string(),
  createdAt: z.number(),
  lastSeenAt: z.number(),
  expiresAt: z.number(),
  isCurrent: z.boolean(),
});
export type ActiveSessionInfo = z.infer<typeof ActiveSessionInfoSchema>;

export const CustomTemplateSchema = z.object({
  id: z.string(),
  ownerId: z.string(),
  orgId: z.string().nullable(),
  title: z.string(),
  description: z.string(),
  type: DocumentTypeSchema,
  createdAt: z.number(),
  updatedAt: z.number(),
});
export type CustomTemplate = z.infer<typeof CustomTemplateSchema>;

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

export const DeleteAccountRequestSchema = z.object({
  /** The caller's own username, typed again to confirm. */
  username: z.string().trim().min(1).max(64),
  /** Required for accounts that sign in with a password. */
  password: z.string().max(128).optional(),
});
export type DeleteAccountRequest = z.infer<typeof DeleteAccountRequestSchema>;

export const CreateFolderRequestSchema = z.object({
  name: z.string().trim().min(1, 'Folder name is required').max(64),
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .optional(),
  parentId: z.string().nullable().optional(),
  orgId: z.string().nullable().optional(),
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

/** Base64 length of an imported document state. Room storage rows are limited to 2 MB. */
export const MAX_INITIAL_STATE_CHARS = 2_400_000;

export const CreateDocumentRequestSchema = z.object({
  title: z.string().trim().min(1, 'Title is required').max(120),
  type: DocumentTypeSchema,
  folderId: z.string().nullable().optional(),
  orgId: z.string().nullable().optional(),
  template: z.string().optional(),
  customTemplateId: z.string().optional(),
  initialMarkdown: z.string().max(500_000).optional(),
  /** Yjs state of an imported file, converted in the browser and base64 encoded. */
  initialState: z.string().max(MAX_INITIAL_STATE_CHARS).optional(),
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
  expiresInHours: z.number().min(1).max(24 * 365).nullable().optional(),
  password: z.string().max(128).nullable().optional(),
});
export type UpdateShareLinkRequest = z.infer<typeof UpdateShareLinkRequestSchema>;

export const UnlockShareLinkRequestSchema = z.object({
  password: z.string().min(1, 'Password is required').max(128),
});
export type UnlockShareLinkRequest = z.infer<typeof UnlockShareLinkRequestSchema>;

export const CreateCommentRequestSchema = z.object({
  content: z.string().trim().min(1, 'Comment cannot be empty').max(2000),
  parentId: z.string().nullable().optional(),
  anchorLabel: z.string().trim().max(160).nullable().optional(),
  anchorRef: z.string().trim().max(160).nullable().optional(),
});
export type CreateCommentRequest = z.infer<typeof CreateCommentRequestSchema>;

export const ResolveCommentRequestSchema = z.object({
  resolved: z.boolean(),
});
export type ResolveCommentRequest = z.infer<typeof ResolveCommentRequestSchema>;

export const SaveCustomTemplateRequestSchema = z.object({
  title: z.string().trim().min(2, 'Template title is required').max(80),
  description: z.string().trim().max(200).optional(),
  orgId: z.string().nullable().optional(),
});
export type SaveCustomTemplateRequest = z.infer<typeof SaveCustomTemplateRequestSchema>;

export const CreateSnapshotRequestSchema = z.object({
  label: z.string().trim().max(80).optional(),
});
export type CreateSnapshotRequest = z.infer<typeof CreateSnapshotRequestSchema>;

export const CreateChatMessageRequestSchema = z.object({
  content: z.string().trim().min(1, 'Message cannot be empty').max(2000),
});
export type CreateChatMessageRequest = z.infer<typeof CreateChatMessageRequestSchema>;

export const VerifyEmailRequestSchema = z
  .object({
    email: z.string().trim().email().optional(),
    code: z
      .string()
      .trim()
      .regex(/^\d{6}$/, 'Enter the 6-digit verification code')
      .optional(),
    token: z.string().trim().min(16).optional(),
  })
  .refine((data) => Boolean(data.token || data.code), {
    message: 'Verification code or token is required',
  });
export type VerifyEmailRequest = z.infer<typeof VerifyEmailRequestSchema>;

export const ResendVerificationRequestSchema = z.object({
  email: z.string().trim().email().optional(),
});
export type ResendVerificationRequest = z.infer<typeof ResendVerificationRequestSchema>;

export const ForgotPasswordRequestSchema = z.object({
  email: z.string().trim().email('Enter a valid email address'),
});
export type ForgotPasswordRequest = z.infer<typeof ForgotPasswordRequestSchema>;

export const ResetPasswordRequestSchema = z
  .object({
    email: z.string().trim().email().optional(),
    code: z
      .string()
      .trim()
      .regex(/^\d{6}$/, 'Enter the 6-digit reset code')
      .optional(),
    token: z.string().trim().min(16).optional(),
    newPassword: z
      .string()
      .min(8, 'Password must be at least 8 characters')
      .max(128, 'Password must be at most 128 characters'),
  })
  .refine((data) => Boolean(data.token || (data.email && data.code)), {
    message: 'Provide either a reset token or your email and 6-digit code',
  });
export type ResetPasswordRequest = z.infer<typeof ResetPasswordRequestSchema>;

export const GuestLoginRequestSchema = z.object({
  displayName: z.string().trim().min(1).max(64).optional(),
});
export type GuestLoginRequest = z.infer<typeof GuestLoginRequestSchema>;

export const UpgradeGuestRequestSchema = RegisterRequestSchema;
export type UpgradeGuestRequest = z.infer<typeof UpgradeGuestRequestSchema>;

export const CreateOrganizationRequestSchema = z.object({
  name: z.string().trim().min(2, 'Team name must be at least 2 characters').max(64),
  description: z.string().trim().max(240).optional(),
  avatarColor: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, 'Invalid hex color')
    .optional(),
});
export type CreateOrganizationRequest = z.infer<typeof CreateOrganizationRequestSchema>;

export const UpdateOrganizationRequestSchema = z.object({
  name: z.string().trim().min(2).max(64).optional(),
  description: z.string().trim().max(240).optional(),
  avatarColor: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, 'Invalid hex color')
    .optional(),
});
export type UpdateOrganizationRequest = z.infer<typeof UpdateOrganizationRequestSchema>;

export const InviteOrgMemberRequestSchema = z.object({
  emailOrUsername: z.string().trim().min(1, 'Email or username is required'),
  role: z.enum(['admin', 'member']),
});
export type InviteOrgMemberRequest = z.infer<typeof InviteOrgMemberRequestSchema>;

export const UpdateOrgMemberRequestSchema = z.object({
  role: z.enum(['admin', 'member']),
});
export type UpdateOrgMemberRequest = z.infer<typeof UpdateOrgMemberRequestSchema>;

// ---------------------------------------------------------------------------
// API Response Envelopes
// ---------------------------------------------------------------------------

export interface DevEmailCodeHint {
  code: string;
  url: string;
  expiresAt: number;
}

export interface AuthProvidersResponse {
  googleEnabled: boolean;
  mailConfigured: boolean;
}

export interface AuthResponse {
  token?: string;
  user: UserPublic;
  stats: UserStats;
  verificationRequired?: boolean;
  message?: string;
  devVerification?: DevEmailCodeHint;
}

export interface ForgotPasswordResponse {
  ok: boolean;
  message: string;
  devReset?: DevEmailCodeHint;
}

export interface OrganizationDetailResponse {
  organization: Organization;
  role: OrgRole;
  members: OrganizationMember[];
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

// ---------------------------------------------------------------------------
// System Admin Types & Schemas
// ---------------------------------------------------------------------------

export const AdminUpdateUserRequestSchema = z
  .object({
    systemRole: SystemRoleSchema.optional(),
    isSuspended: z.boolean().optional(),
    emailVerified: z.boolean().optional(),
  })
  .refine(
    (d) =>
      d.systemRole !== undefined ||
      d.isSuspended !== undefined ||
      d.emailVerified !== undefined,
    { message: 'At least one field must be provided' },
  );
export type AdminUpdateUserRequest = z.infer<typeof AdminUpdateUserRequestSchema>;

export interface AdminOverviewStats {
  usersTotal: number;
  usersRegistered: number;
  usersGuests: number;
  usersAdmins: number;
  usersVerified: number;
  usersSuspended: number;
  orgsTotal: number;
  documentsTotal: number;
  documentsDoc: number;
  documentsPptx: number;
  documentsWhiteboard: number;
  documentsSharedPublic: number;
  documentsTrashed: number;
  activeSessions: number;
  commentsTotal: number;
  snapshotsTotal: number;
}

export interface AdminServiceHealth {
  database: 'ok' | 'error';
  durableObjects: 'ok';
  r2MediaBound: boolean;
  googleOAuthConfigured: boolean;
  mailerConfigured: boolean;
}

export interface AdminOverviewResponse {
  stats: AdminOverviewStats;
  services: AdminServiceHealth;
  timestamp: number;
}

export interface AdminUserRecord extends UserPublic {
  ownedDocumentsCount: number;
  activeSessionsCount: number;
  orgCount: number;
}

export interface AdminDocumentRecord {
  id: string;
  title: string;
  type: DocumentType;
  ownerId: string;
  ownerName: string;
  ownerUsername: string;
  orgId: string | null;
  orgName: string | null;
  shareMode: ShareMode;
  shareHasPassword: boolean;
  shareExpiresAt: number | null;
  deletedAt: number | null;
  collaboratorCount: number;
  commentCount: number;
  createdAt: number;
  updatedAt: number;
}

export interface AdminOrgRecord {
  id: string;
  name: string;
  slug: string;
  description: string;
  avatarColor: string;
  ownerId: string;
  ownerName: string;
  ownerUsername: string;
  memberCount: number;
  documentCount: number;
  createdAt: number;
  updatedAt: number;
}

export interface AdminAuditLogRecord {
  id: string;
  userId: string;
  userName: string;
  userUsername: string;
  userAvatarColor: string;
  documentId: string | null;
  documentTitle: string | null;
  action: string;
  metadata: Record<string, unknown>;
  createdAt: number;
}
