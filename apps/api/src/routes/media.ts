import { Hono } from 'hono';
import type { AppContextEnv } from '../env';
import { bytesToBase64, generateId } from '../lib/crypto';
import { requireAuth } from '../middleware/auth';

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB
const ALLOWED_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/svg+xml',
]);

function extForMime(mime: string): string {
  switch (mime) {
    case 'image/png':
      return 'png';
    case 'image/jpeg':
      return 'jpg';
    case 'image/webp':
      return 'webp';
    case 'image/gif':
      return 'gif';
    case 'image/svg+xml':
      return 'svg';
    default:
      return 'bin';
  }
}

export const mediaRoutes = new Hono<AppContextEnv>();

mediaRoutes.post('/upload', requireAuth, async (c) => {
  const user = c.get('user')!;
  const contentType = c.req.header('Content-Type') ?? '';

  let bytes: Uint8Array;
  let mimeType: string;

  if (contentType.includes('multipart/form-data')) {
    const formData = await c.req.formData();
    const file = formData.get('file');
    if (!file || typeof file === 'string') {
      return c.json({ error: 'Missing file field' }, 400);
    }
    const blob = file as File;
    mimeType = blob.type || 'image/png';
    if (!ALLOWED_MIME_TYPES.has(mimeType)) {
      return c.json({ error: 'Only PNG, JPEG, WebP, GIF, and SVG images are supported' }, 400);
    }
    if (blob.size > MAX_UPLOAD_BYTES) {
      return c.json({ error: 'Image must be smaller than 5 MB' }, 413);
    }
    bytes = new Uint8Array(await blob.arrayBuffer());
  } else {
    return c.json({ error: 'Expected multipart/form-data upload' }, 400);
  }

  // Use Cloudflare R2 when MEDIA bucket binding is configured
  if (c.env.MEDIA) {
    const key = `uploads/${user.id}/${generateId()}.${extForMime(mimeType)}`;
    await c.env.MEDIA.put(key, bytes, {
      httpMetadata: {
        contentType: mimeType,
        cacheControl: 'public, max-age=31536000, immutable',
      },
    });
    return c.json(
      {
        url: `/api/media/${key}`,
        key,
        storage: 'r2',
        size: bytes.byteLength,
        contentType: mimeType,
      },
      201,
    );
  }

  // Fallback for local dev / zero-config free tier without R2 bucket bound
  if (bytes.byteLength > 1.8 * 1024 * 1024) {
    return c.json(
      { error: 'Inline image fallback is limited to 1.8 MB (bind Cloudflare R2 MEDIA for up to 5 MB)' },
      413,
    );
  }
  const dataUrl = `data:${mimeType};base64,${bytesToBase64(bytes)}`;
  return c.json(
    {
      url: dataUrl,
      storage: 'inline',
      size: bytes.byteLength,
      contentType: mimeType,
    },
    201,
  );
});

mediaRoutes.get('/:key{.+}', async (c) => {
  if (!c.env.MEDIA) {
    return c.json({ error: 'R2 media storage is not bound' }, 404);
  }
  const key = c.req.param('key');
  const obj = await c.env.MEDIA.get(key);
  if (!obj) {
    return c.json({ error: 'Media object not found' }, 404);
  }

  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  headers.set('etag', obj.httpEtag);
  if (!headers.has('Cache-Control')) {
    headers.set('Cache-Control', 'public, max-age=31536000, immutable');
  }

  return new Response(obj.body, { headers });
});
