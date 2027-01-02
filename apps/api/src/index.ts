import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { HTTPException } from 'hono/http-exception';
import type { AppContextEnv } from './env';
import { resolveDocumentAccess } from './lib/db';
import { readShareCredentials } from './lib/share';
import { extractAuthToken, resolveSessionUser } from './middleware/auth';
import { authRoutes } from './routes/auth';
import { userRoutes } from './routes/users';
import { folderRoutes } from './routes/folders';
import { documentRoutes } from './routes/documents';
import { permissionRoutes, shareRoutes } from './routes/permissions';
import { snapshotRoutes } from './routes/snapshots';
import { chatRoutes } from './routes/chat';
import { organizationRoutes } from './routes/organizations';
import { commentRoutes } from './routes/comments';
import { fileRoutes } from './routes/files';
import { notificationRoutes } from './routes/notifications';
import { templateRoutes } from './routes/templates';
import { mediaRoutes } from './routes/media';
import { adminRoutes } from './routes/admin';

export { CollabRoom } from './collab-room';
export { FileStore } from './file-store';

const app = new Hono<AppContextEnv>();

app.use(
  '/api/*',
  cors({
    origin: (origin) => origin || '*',
    allowMethods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization'],
    credentials: true,
    maxAge: 86400,
  }),
);

app.onError((err, c) => {
  if (err instanceof HTTPException) {
    return c.json({ error: err.message }, err.status);
  }
  console.error('[api:error]', err);
  return c.json({ error: 'Internal server error' }, 500);
});

app.notFound((c) => c.json({ error: 'Route not found' }, 404));

app.get('/api/health', async (c) => {
  let dbStatus: 'ok' | 'error' = 'ok';
  try {
    await c.env.DB.prepare('SELECT 1').first();
  } catch {
    dbStatus = 'error';
  }
  return c.json({
    ok: dbStatus === 'ok',
    service: 'collabstudio-api',
    db: dbStatus,
    timestamp: Date.now(),
  });
});

// Mount REST route modules
app.route('/api/auth', authRoutes);
app.route('/api/users', userRoutes);
app.route('/api/folders', folderRoutes);
app.route('/api/documents', documentRoutes);
app.route('/api/documents', permissionRoutes);
app.route('/api/documents', snapshotRoutes);
app.route('/api/documents', chatRoutes);
app.route('/api/documents', commentRoutes);
app.route('/api/documents', fileRoutes);
app.route('/api/share', shareRoutes);
app.route('/api/orgs', organizationRoutes);
app.route('/api/notifications', notificationRoutes);
app.route('/api/templates', templateRoutes);
app.route('/api/media', mediaRoutes);
app.route('/api/admin', adminRoutes);

// WebSocket upgrade route -> CollabRoom Durable Object
app.get('/ws/rooms/:documentId', async (c) => {
  const upgradeHeader = c.req.header('Upgrade');
  if (!upgradeHeader || upgradeHeader.toLowerCase() !== 'websocket') {
    return c.json({ error: 'Expected WebSocket upgrade request' }, 426);
  }

  const documentId = c.req.param('documentId');
  const share = readShareCredentials(c, documentId);

  const authToken = extractAuthToken(c);
  const resolvedSession = authToken ? await resolveSessionUser(c.env.DB, authToken) : null;
  const user = resolvedSession?.user ?? null;

  const access = await resolveDocumentAccess(c.env.DB, documentId, user?.id ?? null, {
    ...share,
    includeDeleted: false,
  });

  if (!access) {
    if (!user && !share.shareToken) {
      return c.json({ error: 'Authentication required' }, 401);
    }
    return c.json({ error: 'Access denied' }, 403);
  }

  const stub = c.env.COLLAB_ROOM.get(c.env.COLLAB_ROOM.idFromName(documentId));
  const headers = new Headers(c.req.raw.headers);
  headers.set('X-User-Id', user?.id ?? `guest-${crypto.randomUUID().slice(0, 8)}`);
  headers.set('X-User-Name', user?.displayName ?? 'Guest');
  headers.set('X-User-Color', user?.avatarColor ?? '#475569');
  headers.set('X-User-Role', access.role);
  headers.set('X-Document-Id', documentId);

  const forwardReq = new Request(c.req.raw.url, {
    method: 'GET',
    headers,
  });

  return stub.fetch(forwardReq);
});

export default app;
