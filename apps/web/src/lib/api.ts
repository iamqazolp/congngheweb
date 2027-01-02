import type {
  ActiveSessionInfo,
  ActivityLog,
  AdminAuditLogRecord,
  AdminDocumentRecord,
  AdminOrgRecord,
  AdminOverviewResponse,
  AdminUpdateUserRequest,
  AdminUserRecord,
  AppNotification,
  AuthProvidersResponse,
  AuthResponse,
  ChatMessage,
  CreateChatMessageRequest,
  CreateCommentRequest,
  CreateDocumentRequest,
  CreateFolderRequest,
  CreateOrganizationRequest,
  CreateSnapshotRequest,
  CustomTemplate,
  DevEmailCodeHint,
  DocumentComment,
  DocumentDetailResponse,
  DocumentPermission,
  DocumentRecord,
  DocumentScope,
  DocumentSnapshot,
  DocumentType,
  Folder,
  ForgotPasswordRequest,
  ForgotPasswordResponse,
  GuestLoginRequest,
  InviteOrgMemberRequest,
  InvitePermissionRequest,
  LoginRequest,
  MeResponse,
  Organization,
  OrganizationDetailResponse,
  OrganizationMember,
  RegisterRequest,
  ResendVerificationRequest,
  ResetPasswordRequest,
  ResolveCommentRequest,
  SaveCustomTemplateRequest,
  ShareLinkInfo,
  TransferOwnershipRequest,
  UnlockShareLinkRequest,
  UpdateDocumentRequest,
  UpdateFolderRequest,
  UpdateOrgMemberRequest,
  UpdateOrganizationRequest,
  UpdatePermissionRequest,
  DeleteAccountRequest,
  DocumentFile,
  UpdateProfileRequest,
  UpdateShareLinkRequest,
  UpgradeGuestRequest,
  UserPublic,
  UserStats,
  UserSummary,
  VerifyEmailRequest,
} from '@collabstudio/shared';

const TOKEN_STORAGE_KEY = 'collabstudio_session_token';

export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly details?: unknown;

  constructor(message: string, status: number, code?: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null): void {
  try {
    if (token) {
      localStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit & { token?: string | null } = {},
): Promise<T> {
  const { token, headers, body, ...rest } = options;
  const authToken = token !== undefined ? token : getStoredToken();

  const mergedHeaders = new Headers(headers);
  if (authToken) {
    mergedHeaders.set('Authorization', `Bearer ${authToken}`);
  }
  if (body && !(body instanceof FormData) && !mergedHeaders.has('Content-Type')) {
    mergedHeaders.set('Content-Type', 'application/json');
  }

  const res = await fetch(path, {
    ...rest,
    headers: mergedHeaders,
    body,
    credentials: 'include',
  });

  if (!res.ok) {
    let payload: { error?: string; code?: string; details?: unknown } = {};
    try {
      payload = await res.json();
    } catch {
      payload = { error: res.statusText || 'Request failed' };
    }
    throw new ApiError(
      payload.error ?? `Request failed (${res.status})`,
      res.status,
      payload.code,
      payload.details,
    );
  }

  if (res.status === 204) {
    return undefined as T;
  }

  return (await res.json()) as T;
}

export interface ListDocumentsParams {
  scope?: DocumentScope;
  type?: DocumentType;
  folderId?: string | null;
  orgId?: string | null;
  q?: string;
}

function filesPath(
  documentId: string,
  fileId: string,
  query: { shareToken?: string | null; name?: string },
): string {
  const params = new URLSearchParams();
  if (query.name) params.set('name', query.name);
  if (query.shareToken) params.set('shareToken', query.shareToken);
  const qs = params.toString();
  const base = `/api/documents/${encodeURIComponent(documentId)}/files`;
  return `${base}${fileId ? `/${encodeURIComponent(fileId)}` : ''}${qs ? `?${qs}` : ''}`;
}

export const api = {
  // Auth & Users
  authProviders: () => apiFetch<AuthProvidersResponse>('/api/auth/providers'),
  register: (data: RegisterRequest) =>
    apiFetch<AuthResponse>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  login: (data: LoginRequest) =>
    apiFetch<AuthResponse>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  loginAsGuest: (data: GuestLoginRequest = {}) =>
    apiFetch<AuthResponse>('/api/auth/guest', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  upgradeGuest: (data: UpgradeGuestRequest) =>
    apiFetch<{
      user: UserPublic;
      stats: UserStats;
      verificationRequired?: boolean;
      devVerification?: DevEmailCodeHint;
    }>('/api/auth/upgrade-guest', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  verifyEmail: (data: VerifyEmailRequest) =>
    apiFetch<{ ok: boolean; token?: string; user: UserPublic; stats: UserStats }>(
      '/api/auth/verify-email',
      {
        method: 'POST',
        body: JSON.stringify(data),
      },
    ),
  resendVerification: (data: ResendVerificationRequest = {}) =>
    apiFetch<{
      ok: boolean;
      alreadyVerified?: boolean;
      message: string;
      devVerification?: DevEmailCodeHint;
    }>('/api/auth/resend-verification', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  forgotPassword: (data: ForgotPasswordRequest) =>
    apiFetch<ForgotPasswordResponse>('/api/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  resetPassword: (data: ResetPasswordRequest) =>
    apiFetch<{ ok: boolean; message: string }>('/api/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  logout: () => apiFetch<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  me: () => apiFetch<MeResponse>('/api/auth/me'),
  updateProfile: (data: UpdateProfileRequest) =>
    apiFetch<MeResponse>('/api/auth/profile', {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),
  deleteAccount: (data: DeleteAccountRequest) =>
    apiFetch<{ ok: boolean }>('/api/auth/me', {
      method: 'DELETE',
      body: JSON.stringify(data),
    }),
  searchUsers: (q: string) =>
    apiFetch<{ users: UserSummary[] }>(`/api/users/search?q=${encodeURIComponent(q)}`),
  myActivity: () => apiFetch<{ activities: ActivityLog[] }>('/api/users/me/activity'),

  // Active Sessions
  listSessions: () => apiFetch<{ sessions: ActiveSessionInfo[] }>('/api/auth/sessions'),
  revokeSession: (sessionId: string) =>
    apiFetch<{ ok: boolean; revokedCurrent: boolean }>(
      `/api/auth/sessions/${encodeURIComponent(sessionId)}`,
      { method: 'DELETE' },
    ),
  revokeOtherSessions: () =>
    apiFetch<{ ok: boolean; revokedCount: number }>('/api/auth/sessions/revoke-others', {
      method: 'POST',
    }),

  // Organizations / Teams
  listOrganizations: () => apiFetch<{ organizations: Organization[] }>('/api/orgs'),
  createOrganization: (data: CreateOrganizationRequest) =>
    apiFetch<{ organization: Organization }>('/api/orgs', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  getOrganization: (id: string) =>
    apiFetch<OrganizationDetailResponse>(`/api/orgs/${encodeURIComponent(id)}`),
  updateOrganization: (id: string, data: UpdateOrganizationRequest) =>
    apiFetch<{ organization: Organization }>(`/api/orgs/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),
  deleteOrganization: (id: string) =>
    apiFetch<{ ok: boolean }>(`/api/orgs/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  inviteOrgMember: (orgId: string, data: InviteOrgMemberRequest) =>
    apiFetch<{ member: OrganizationMember }>(
      `/api/orgs/${encodeURIComponent(orgId)}/members`,
      {
        method: 'POST',
        body: JSON.stringify(data),
      },
    ),
  updateOrgMember: (orgId: string, userId: string, data: UpdateOrgMemberRequest) =>
    apiFetch<{ member: OrganizationMember }>(
      `/api/orgs/${encodeURIComponent(orgId)}/members/${encodeURIComponent(userId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(data),
      },
    ),
  removeOrgMember: (orgId: string, userId: string) =>
    apiFetch<{ ok: boolean }>(
      `/api/orgs/${encodeURIComponent(orgId)}/members/${encodeURIComponent(userId)}`,
      { method: 'DELETE' },
    ),

  // Folders
  listFolders: (orgId?: string | null) => {
    const qs = orgId ? `?orgId=${encodeURIComponent(orgId)}` : '';
    return apiFetch<{ folders: Folder[] }>(`/api/folders${qs}`);
  },
  createFolder: (data: CreateFolderRequest) =>
    apiFetch<{ folder: Folder }>('/api/folders', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  updateFolder: (id: string, data: UpdateFolderRequest) =>
    apiFetch<{ folder: Folder }>(`/api/folders/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),
  deleteFolder: (id: string) =>
    apiFetch<{ ok: boolean }>(`/api/folders/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // Documents
  listDocuments: (params: ListDocumentsParams = {}) => {
    const search = new URLSearchParams();
    if (params.scope) search.set('scope', params.scope);
    if (params.type) search.set('type', params.type);
    if (params.folderId) search.set('folderId', params.folderId);
    if (params.orgId) search.set('orgId', params.orgId);
    if (params.q) search.set('q', params.q);
    const qs = search.toString();
    return apiFetch<{ documents: DocumentRecord[] }>(`/api/documents${qs ? `?${qs}` : ''}`);
  },
  createDocument: (data: CreateDocumentRequest) =>
    apiFetch<{ document: DocumentRecord }>('/api/documents', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  getDocument: (id: string, shareToken?: string | null) => {
    const qs = shareToken ? `?shareToken=${encodeURIComponent(shareToken)}` : '';
    return apiFetch<DocumentDetailResponse>(`/api/documents/${encodeURIComponent(id)}${qs}`);
  },
  updateDocument: (id: string, data: UpdateDocumentRequest) =>
    apiFetch<{ document: DocumentRecord }>(`/api/documents/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),
  duplicateDocument: (id: string, shareToken?: string | null) => {
    const qs = shareToken ? `?shareToken=${encodeURIComponent(shareToken)}` : '';
    return apiFetch<{ document: DocumentRecord }>(
      `/api/documents/${encodeURIComponent(id)}/duplicate${qs}`,
      { method: 'POST' },
    );
  },
  deleteDocument: (id: string, permanent = false) =>
    apiFetch<{ ok: boolean }>(
      `/api/documents/${encodeURIComponent(id)}${permanent ? '?permanent=true' : ''}`,
      { method: 'DELETE' },
    ),
  restoreDocument: (id: string) =>
    apiFetch<{ document: DocumentRecord }>(`/api/documents/${encodeURIComponent(id)}/restore`, {
      method: 'POST',
    }),

  // Permissions & Share Links
  listPermissions: (documentId: string) =>
    apiFetch<{ permissions: DocumentPermission[] }>(
      `/api/documents/${encodeURIComponent(documentId)}/permissions`,
    ),
  invitePermission: (documentId: string, data: InvitePermissionRequest) =>
    apiFetch<{ permission: DocumentPermission }>(
      `/api/documents/${encodeURIComponent(documentId)}/permissions`,
      {
        method: 'POST',
        body: JSON.stringify(data),
      },
    ),
  updatePermission: (documentId: string, userId: string, data: UpdatePermissionRequest) =>
    apiFetch<{ permission: DocumentPermission }>(
      `/api/documents/${encodeURIComponent(documentId)}/permissions/${encodeURIComponent(userId)}`,
      { method: 'PATCH', body: JSON.stringify(data) },
    ),
  removePermission: (documentId: string, userId: string) =>
    apiFetch<{ ok: boolean }>(
      `/api/documents/${encodeURIComponent(documentId)}/permissions/${encodeURIComponent(userId)}`,
      { method: 'DELETE' },
    ),
  transferOwnership: (documentId: string, data: TransferOwnershipRequest) =>
    apiFetch<{ ok: boolean }>(
      `/api/documents/${encodeURIComponent(documentId)}/transfer-ownership`,
      {
        method: 'POST',
        body: JSON.stringify(data),
      },
    ),
  updateShareLink: (documentId: string, data: UpdateShareLinkRequest) =>
    apiFetch<{ document: DocumentRecord }>(
      `/api/documents/${encodeURIComponent(documentId)}/share-link`,
      {
        method: 'PATCH',
        body: JSON.stringify(data),
      },
    ),
  resolveShareToken: (token: string) =>
    apiFetch<ShareLinkInfo & { requiresAuth?: boolean }>(`/api/share/${encodeURIComponent(token)}`),
  unlockShareToken: (token: string, data: UnlockShareLinkRequest) =>
    apiFetch<ShareLinkInfo & { unlocked: boolean; requiresAuth?: boolean }>(
      `/api/share/${encodeURIComponent(token)}/unlock`,
      {
        method: 'POST',
        body: JSON.stringify(data),
      },
    ),

  // Snapshots
  listSnapshots: (documentId: string, shareToken?: string | null) => {
    const qs = shareToken ? `?shareToken=${encodeURIComponent(shareToken)}` : '';
    return apiFetch<{ snapshots: DocumentSnapshot[] }>(
      `/api/documents/${encodeURIComponent(documentId)}/snapshots${qs}`,
    );
  },
  createSnapshot: (documentId: string, data: CreateSnapshotRequest = {}) =>
    apiFetch<{ snapshot: DocumentSnapshot }>(
      `/api/documents/${encodeURIComponent(documentId)}/snapshots`,
      {
        method: 'POST',
        body: JSON.stringify(data),
      },
    ),
  restoreSnapshot: (documentId: string, snapshotId: string) =>
    apiFetch<{ ok: boolean }>(
      `/api/documents/${encodeURIComponent(documentId)}/snapshots/${encodeURIComponent(snapshotId)}/restore`,
      {
        method: 'POST',
      },
    ),

  // Chat
  listChat: (documentId: string, shareToken?: string | null) => {
    const qs = shareToken ? `?shareToken=${encodeURIComponent(shareToken)}` : '';
    return apiFetch<{ messages: ChatMessage[] }>(
      `/api/documents/${encodeURIComponent(documentId)}/chat${qs}`,
    );
  },
  sendChat: (documentId: string, data: CreateChatMessageRequest, shareToken?: string | null) => {
    const qs = shareToken ? `?shareToken=${encodeURIComponent(shareToken)}` : '';
    return apiFetch<{ message: ChatMessage }>(
      `/api/documents/${encodeURIComponent(documentId)}/chat${qs}`,
      {
        method: 'POST',
        body: JSON.stringify(data),
      },
    );
  },

  // Inline Comments
  listComments: (documentId: string, shareToken?: string | null) => {
    const qs = shareToken ? `?shareToken=${encodeURIComponent(shareToken)}` : '';
    return apiFetch<{ comments: DocumentComment[] }>(
      `/api/documents/${encodeURIComponent(documentId)}/comments${qs}`,
    );
  },
  createComment: (
    documentId: string,
    data: CreateCommentRequest,
    shareToken?: string | null,
  ) => {
    const qs = shareToken ? `?shareToken=${encodeURIComponent(shareToken)}` : '';
    return apiFetch<{ comment: DocumentComment }>(
      `/api/documents/${encodeURIComponent(documentId)}/comments${qs}`,
      {
        method: 'POST',
        body: JSON.stringify(data),
      },
    );
  },
  resolveComment: (documentId: string, commentId: string, data: ResolveCommentRequest) =>
    apiFetch<{ comment: DocumentComment }>(
      `/api/documents/${encodeURIComponent(documentId)}/comments/${encodeURIComponent(commentId)}/resolve`,
      {
        method: 'PATCH',
        body: JSON.stringify(data),
      },
    ),
  deleteComment: (documentId: string, commentId: string) =>
    apiFetch<{ ok: boolean }>(
      `/api/documents/${encodeURIComponent(documentId)}/comments/${encodeURIComponent(commentId)}`,
      { method: 'DELETE' },
    ),

  // Notifications
  listNotifications: () =>
    apiFetch<{ notifications: AppNotification[]; unreadCount: number }>('/api/notifications'),
  markNotificationRead: (id: string) =>
    apiFetch<{ ok: boolean }>(`/api/notifications/${encodeURIComponent(id)}/read`, {
      method: 'PATCH',
    }),
  markAllNotificationsRead: () =>
    apiFetch<{ ok: boolean }>('/api/notifications/read-all', { method: 'POST' }),

  // Custom Templates
  listCustomTemplates: (params: { orgId?: string | null; type?: DocumentType } = {}) => {
    const search = new URLSearchParams();
    if (params.orgId) search.set('orgId', params.orgId);
    if (params.type) search.set('type', params.type);
    const qs = search.toString();
    return apiFetch<{ templates: CustomTemplate[] }>(`/api/templates${qs ? `?${qs}` : ''}`);
  },
  saveDocumentAsTemplate: (documentId: string, data: SaveCustomTemplateRequest) =>
    apiFetch<{ template: CustomTemplate }>(
      `/api/templates/from-document/${encodeURIComponent(documentId)}`,
      {
        method: 'POST',
        body: JSON.stringify(data),
      },
    ),
  deleteCustomTemplate: (templateId: string) =>
    apiFetch<{ ok: boolean }>(`/api/templates/${encodeURIComponent(templateId)}`, {
      method: 'DELETE',
    }),

  // Files attached to a document
  listFiles: (documentId: string, shareToken?: string | null) =>
    apiFetch<{ files: DocumentFile[] }>(filesPath(documentId, '', { shareToken })),
  fileUrl: (documentId: string, fileId: string, shareToken?: string | null) =>
    filesPath(documentId, fileId, { shareToken }),
  deleteFile: (documentId: string, fileId: string, shareToken?: string | null) =>
    apiFetch<{ ok: boolean }>(filesPath(documentId, fileId, { shareToken }), { method: 'DELETE' }),
  /** XMLHttpRequest because fetch cannot report upload progress. */
  uploadFile: (
    documentId: string,
    file: File,
    shareToken: string | null | undefined,
    onProgress: (percent: number) => void,
  ) =>
    new Promise<{ file: DocumentFile }>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', filesPath(documentId, '', { shareToken, name: file.name }));
      const authToken = getStoredToken();
      if (authToken) xhr.setRequestHeader('Authorization', `Bearer ${authToken}`);
      xhr.setRequestHeader('Content-Type', 'application/octet-stream');
      xhr.responseType = 'json';
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100));
      };
      xhr.onload = () => {
        const body = xhr.response as { file?: DocumentFile; error?: string; code?: string } | null;
        if (xhr.status >= 200 && xhr.status < 300 && body?.file) {
          resolve({ file: body.file });
        } else {
          reject(
            new ApiError(body?.error ?? `Upload failed (${xhr.status})`, xhr.status, body?.code),
          );
        }
      };
      xhr.onerror = () => reject(new ApiError('Connection lost during upload', 0));
      xhr.send(file);
    }),

  // Media Upload (R2 or inline fallback)
  uploadMedia: (file: File) => {
    const formData = new FormData();
    formData.append('file', file);
    return apiFetch<{ url: string; storage: 'r2' | 'inline'; contentType: string; size: number }>(
      '/api/media/upload',
      {
        method: 'POST',
        body: formData,
      },
    );
  },

  // System Admin
  adminOverview: () => apiFetch<AdminOverviewResponse>('/api/admin/overview'),
  adminListUsers: (params: { q?: string; filter?: string } = {}) => {
    const search = new URLSearchParams();
    if (params.q) search.set('q', params.q);
    if (params.filter && params.filter !== 'all') search.set('filter', params.filter);
    const qs = search.toString();
    return apiFetch<{ users: AdminUserRecord[] }>(`/api/admin/users${qs ? `?${qs}` : ''}`);
  },
  adminUpdateUser: (userId: string, data: AdminUpdateUserRequest) =>
    apiFetch<{ ok: boolean }>(`/api/admin/users/${encodeURIComponent(userId)}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),
  adminRevokeUserSessions: (userId: string) =>
    apiFetch<{ ok: boolean; revokedCount: number }>(
      `/api/admin/users/${encodeURIComponent(userId)}/revoke-sessions`,
      { method: 'POST' },
    ),
  adminDeleteUser: (userId: string) =>
    apiFetch<{ ok: boolean }>(`/api/admin/users/${encodeURIComponent(userId)}`, {
      method: 'DELETE',
    }),
  adminListDocuments: (params: { q?: string; type?: string; shareOnly?: boolean } = {}) => {
    const search = new URLSearchParams();
    if (params.q) search.set('q', params.q);
    if (params.type && params.type !== 'all') search.set('type', params.type);
    if (params.shareOnly) search.set('shareOnly', '1');
    const qs = search.toString();
    return apiFetch<{ documents: AdminDocumentRecord[] }>(
      `/api/admin/documents${qs ? `?${qs}` : ''}`,
    );
  },
  adminDisableDocumentShare: (docId: string) =>
    apiFetch<{ ok: boolean }>(`/api/admin/documents/${encodeURIComponent(docId)}/disable-share`, {
      method: 'POST',
    }),
  adminDeleteDocument: (docId: string) =>
    apiFetch<{ ok: boolean }>(`/api/admin/documents/${encodeURIComponent(docId)}`, {
      method: 'DELETE',
    }),
  adminListOrgs: (q?: string) => {
    const qs = q ? `?q=${encodeURIComponent(q)}` : '';
    return apiFetch<{ orgs: AdminOrgRecord[] }>(`/api/admin/orgs${qs ? qs : ''}`);
  },
  adminDeleteOrg: (orgId: string) =>
    apiFetch<{ ok: boolean }>(`/api/admin/orgs/${encodeURIComponent(orgId)}`, {
      method: 'DELETE',
    }),
  adminListAuditLogs: (params: { q?: string; action?: string } = {}) => {
    const search = new URLSearchParams();
    if (params.q) search.set('q', params.q);
    if (params.action && params.action !== 'all') search.set('action', params.action);
    const qs = search.toString();
    return apiFetch<{ logs: AdminAuditLogRecord[] }>(
      `/api/admin/audit-logs${qs ? `?${qs}` : ''}`,
    );
  },
};
