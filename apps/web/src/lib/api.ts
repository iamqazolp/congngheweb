import type {
  ActivityLog,
  AuthResponse,
  ChatMessage,
  CreateChatMessageRequest,
  CreateDocumentRequest,
  CreateFolderRequest,
  CreateSnapshotRequest,
  DocumentDetailResponse,
  DocumentPermission,
  DocumentRecord,
  DocumentScope,
  DocumentSnapshot,
  DocumentType,
  Folder,
  InvitePermissionRequest,
  LoginRequest,
  MeResponse,
  RegisterRequest,
  ShareLinkInfo,
  TransferOwnershipRequest,
  UpdateDocumentRequest,
  UpdateFolderRequest,
  UpdatePermissionRequest,
  UpdateProfileRequest,
  UpdateShareLinkRequest,
  UserSummary,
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
  q?: string;
}

export const api = {
  // Auth & Users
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
  logout: () => apiFetch<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  me: () => apiFetch<MeResponse>('/api/auth/me'),
  updateProfile: (data: UpdateProfileRequest) =>
    apiFetch<MeResponse>('/api/auth/profile', {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),
  searchUsers: (q: string) =>
    apiFetch<{ users: UserSummary[] }>(`/api/users/search?q=${encodeURIComponent(q)}`),
  myActivity: () => apiFetch<{ activities: ActivityLog[] }>('/api/users/me/activity'),

  // Folders
  listFolders: () => apiFetch<{ folders: Folder[] }>('/api/folders'),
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
  duplicateDocument: (id: string) =>
    apiFetch<{ document: DocumentRecord }>(`/api/documents/${encodeURIComponent(id)}/duplicate`, {
      method: 'POST',
    }),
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
};
