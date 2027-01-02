import { Hono, type Context } from 'hono';
import {
  ALLOWED_FILES_LABEL,
  canEdit,
  fileExtension,
  isAllowedFileName,
  MAX_DOCUMENT_FILES_BYTES,
  MAX_FILE_BYTES,
  type DocumentFile,
} from '@collabstudio/shared';
import type { AppContextEnv } from '../env';
import { generateId } from '../lib/crypto';
import {
  broadcastRoomEvent,
  destroyFiles,
  getFileStub,
  logActivity,
  resolveDocumentAccess,
} from '../lib/db';
import { readShareCredentials } from '../lib/share';
import { optionalAuth, requireAuth } from '../middleware/auth';

export const fileRoutes = new Hono<AppContextEnv>();

interface FileRow {
  id: string;
  document_id: string;
  uploaded_by: string | null;
  uploader_name: string | null;
  name: string;
  size: number;
  created_at: number;
}

const SELECT_FILE = `SELECT f.*, u.display_name AS uploader_name
  FROM document_files f LEFT JOIN users u ON u.id = f.uploaded_by`;

const TOO_LARGE = {
  error: `Files must be ${MAX_FILE_BYTES / 1024 / 1024} MB or smaller`,
  code: 'FILE_TOO_LARGE',
};

const WRONG_TYPE = {
  error: `This file type is not supported. Allowed: ${ALLOWED_FILES_LABEL}`,
  code: 'FILE_TYPE',
};

function mapFile(row: FileRow): DocumentFile {
  return {
    id: row.id,
    documentId: row.document_id,
    name: row.name,
    size: row.size,
    uploadedBy: row.uploaded_by,
    uploaderName: row.uploader_name ?? 'Deleted user',
    createdAt: row.created_at,
  };
}

/** Keep a readable name, without path parts or control characters. */
export function cleanFileName(raw: string): string {
  const name = raw
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(/[\\/]/g, '_')
    .trim();
  return Array.from(name).slice(0, 180).join('');
}

export function attachmentHeader(name: string): string {
  const ascii = name.replace(/[^\x20-\x7e]|["\\%]/g, '_');
  const encoded = encodeURIComponent(name).replace(
    /['()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

function accessFor(c: Context<AppContextEnv>, documentId: string) {
  return resolveDocumentAccess(c.env.DB, documentId, c.get('user')?.id ?? null, {
    ...readShareCredentials(c, documentId),
    includeDeleted: false,
  });
}

fileRoutes.get('/:id/files', optionalAuth, async (c) => {
  const documentId = c.req.param('id');
  if (!(await accessFor(c, documentId))) {
    return c.json({ error: 'Document not found or access denied' }, 404);
  }
  const { results } = await c.env.DB.prepare(
    `${SELECT_FILE} WHERE f.document_id = ? ORDER BY f.created_at DESC LIMIT 500`,
  )
    .bind(documentId)
    .all<FileRow>();
  return c.json({ files: (results ?? []).map(mapFile) });
});

/** The request body is the file itself, so it can be streamed without buffering it here. */
fileRoutes.post('/:id/files', requireAuth, async (c) => {
  const user = c.get('user')!;
  const documentId = c.req.param('id');
  const access = await accessFor(c, documentId);
  if (!access) return c.json({ error: 'Document not found or access denied' }, 404);
  if (!canEdit(access.role)) return c.json({ error: 'Only editors can upload files' }, 403);
  if (user.isGuest) {
    return c.json({ error: 'Create an account to upload files', code: 'GUEST_UPLOAD' }, 403);
  }

  const name = cleanFileName(c.req.query('name') ?? '');
  if (!name) return c.json({ error: 'File name is required' }, 400);

  if (!isAllowedFileName(name)) return c.json(WRONG_TYPE, 415);

  const declared = Number(c.req.header('Content-Length') ?? 0);
  if (declared > MAX_FILE_BYTES) return c.json(TOO_LARGE, 413);

  const total = await c.env.DB.prepare(
    'SELECT COALESCE(SUM(size), 0) AS bytes FROM document_files WHERE document_id = ?',
  )
    .bind(documentId)
    .first<{ bytes: number }>();
  if ((total?.bytes ?? 0) + declared > MAX_DOCUMENT_FILES_BYTES) {
    return c.json(
      {
        error: `This document has reached its ${MAX_DOCUMENT_FILES_BYTES / 1024 / 1024} MB file limit`,
        code: 'FILE_QUOTA',
      },
      413,
    );
  }

  const id = generateId();
  const stored = await getFileStub(c.env, id).fetch('https://file-store/', {
    method: 'PUT',
    headers: { 'X-File-Extension': fileExtension(name) },
    body: c.req.raw.body,
  });
  if (stored.status === 413) return c.json(TOO_LARGE, 413);
  if (stored.status === 415) {
    return c.json({ ...WRONG_TYPE, error: 'The content does not match the file extension' }, 415);
  }
  if (!stored.ok) return c.json({ error: 'Upload was interrupted' }, 400);
  const { size } = (await stored.json()) as { size: number };
  if (size === 0) {
    await destroyFiles(c.env, [id]);
    return c.json({ error: 'The file is empty' }, 400);
  }

  const now = Date.now();
  try {
    await c.env.DB.prepare(
      'INSERT INTO document_files (id, document_id, uploaded_by, name, size, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    )
      .bind(id, documentId, user.id, name, size, now)
      .run();
  } catch (err) {
    // For example the document was deleted during the upload
    await destroyFiles(c.env, [id]);
    throw err;
  }

  await logActivity(c.env.DB, {
    userId: user.id,
    documentId,
    action: 'file.uploaded',
    metadata: { name, size },
  });
  await broadcastRoomEvent(c.env, documentId, { type: 'files_updated', timestamp: now });

  return c.json(
    {
      file: mapFile({
        id,
        document_id: documentId,
        uploaded_by: user.id,
        uploader_name: user.displayName,
        name,
        size,
        created_at: now,
      }),
    },
    201,
  );
});

fileRoutes.get('/:id/files/:fileId', optionalAuth, async (c) => {
  const documentId = c.req.param('id');
  if (!(await accessFor(c, documentId))) {
    return c.json({ error: 'Document not found or access denied' }, 404);
  }
  const row = await c.env.DB.prepare(`${SELECT_FILE} WHERE f.id = ? AND f.document_id = ?`)
    .bind(c.req.param('fileId'), documentId)
    .first<FileRow>();
  if (!row) return c.json({ error: 'File not found' }, 404);

  const stored = await getFileStub(c.env, row.id).fetch('https://file-store/');
  if (!stored.ok || !stored.body) return c.json({ error: 'File not found' }, 404);

  // Always a download with a neutral type: an uploaded file must never run as a page
  // on this origin. FixedLengthStream sets Content-Length, so the browser can show progress.
  return new Response(stored.body.pipeThrough(new FixedLengthStream(row.size)), {
    headers: {
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': attachmentHeader(row.name),
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "sandbox; default-src 'none'",
      'Cache-Control': 'private, no-store',
    },
  });
});

fileRoutes.delete('/:id/files/:fileId', requireAuth, async (c) => {
  const user = c.get('user')!;
  const documentId = c.req.param('id');
  const access = await accessFor(c, documentId);
  if (!access) return c.json({ error: 'Document not found or access denied' }, 404);
  if (!canEdit(access.role)) return c.json({ error: 'Only editors can delete files' }, 403);

  const row = await c.env.DB.prepare(
    'DELETE FROM document_files WHERE id = ? AND document_id = ? RETURNING id, name',
  )
    .bind(c.req.param('fileId'), documentId)
    .first<{ id: string; name: string }>();
  if (!row) return c.json({ error: 'File not found' }, 404);

  await destroyFiles(c.env, [row.id]);
  await logActivity(c.env.DB, {
    userId: user.id,
    documentId,
    action: 'file.deleted',
    metadata: { name: row.name },
  });
  await broadcastRoomEvent(c.env, documentId, { type: 'files_updated', timestamp: Date.now() });
  return c.json({ ok: true });
});
