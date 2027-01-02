import { describe, expect, it } from 'vitest';
import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';
import * as syncProtocol from 'y-protocols/sync';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as Y from 'yjs';
import {
  AdminUpdateUserRequestSchema,
  canComment,
  canEdit,
  CreateOrganizationRequestSchema,
  decodeRoomEventPayload,
  encodeRoomEventFrame,
  ForgotPasswordRequestSchema,
  maxRole,
  MSG_AWARENESS,
  MSG_ROOM_EVENT,
  MSG_SYNC,
  ResetPasswordRequestSchema,
  seedYDocFromTemplate,
  SystemRoleSchema,
  unwrapWireFrame,
  VerifyEmailRequestSchema,
  wrapWireFrame,
} from '@collabstudio/shared';
import { Hono } from 'hono';
import type { AppContextEnv } from './env';
import { requireAdmin, requireAuth } from './middleware/auth';
import {
  base64ToBytes,
  bytesToBase64,
  generateOtpCode,
  generateSessionToken,
  generateShareToken,
  hashPassword,
  pickAvatarColor,
  sha256Hex,
  timingSafeEqual,
  toUint8Array,
  verifyPassword,
} from './lib/crypto';
import { resolveDocumentAccess, summarizeYjsState } from './lib/db';
import { computeShareUnlockProof, shareUnlockCookieName } from './lib/share';
import { chatRoutes } from './routes/chat';
import { commentRoutes } from './routes/comments';
import { documentRoutes } from './routes/documents';
import { attachmentHeader, cleanFileName } from './routes/files';
import { snapshotRoutes } from './routes/snapshots';

describe('crypto helpers', () => {
  it('hashes and verifies passwords with PBKDF2-SHA256 and random salts', async () => {
    const first = await hashPassword('CorrectHorseBatteryStaple!');
    const second = await hashPassword('CorrectHorseBatteryStaple!');

    expect(first.salt).not.toBe(second.salt);
    expect(first.hash).not.toBe(second.hash);
    expect(first.hash).toHaveLength(64);
    expect(first.salt).toHaveLength(32);

    expect(await verifyPassword('CorrectHorseBatteryStaple!', first.hash, first.salt)).toBe(true);
    expect(await verifyPassword('WrongPassword!', first.hash, first.salt)).toBe(false);
    expect(await verifyPassword('CorrectHorseBatteryStaple!', 'badhex', first.salt)).toBe(false);
  });

  it('performs constant-time byte comparison', () => {
    const a = new Uint8Array([1, 2, 3, 4]);
    const b = new Uint8Array([1, 2, 3, 4]);
    const c = new Uint8Array([1, 2, 3, 5]);
    const d = new Uint8Array([1, 2, 3]);

    expect(timingSafeEqual(a, b)).toBe(true);
    expect(timingSafeEqual(a, c)).toBe(false);
    expect(timingSafeEqual(a, d)).toBe(false);
  });

  it('generates opaque session and share tokens and hashes deterministically', async () => {
    const sessionA = generateSessionToken();
    const sessionB = generateSessionToken();
    expect(sessionA).not.toBe(sessionB);
    expect(sessionA.length).toBeGreaterThanOrEqual(40);
    expect(sessionA).not.toMatch(/[+/=]/);

    const share = generateShareToken();
    expect(share.length).toBeGreaterThanOrEqual(28);
    expect(share).not.toMatch(/[+/=]/);

    const digestA = await sha256Hex(sessionA);
    const digestB = await sha256Hex(sessionA);
    const digestC = await sha256Hex(sessionB);
    expect(digestA).toBe(digestB);
    expect(digestA).not.toBe(digestC);
    expect(digestA).toHaveLength(64);
  });

  it('round-trips binary payloads through base64 and toUint8Array', () => {
    const sample = new Uint8Array([0, 1, 2, 127, 128, 254, 255]);
    const b64 = bytesToBase64(sample);
    expect(base64ToBytes(b64)).toEqual(sample);
    expect(toUint8Array(sample)).toEqual(sample);
    expect(toUint8Array(sample.buffer)).toEqual(sample);
    expect(toUint8Array(Array.from(sample))).toEqual(sample);
    expect(toUint8Array(b64)).toEqual(sample);
    expect(toUint8Array(null)).toEqual(new Uint8Array(0));
  });

  it('picks deterministic valid hex avatar colors', () => {
    const c1 = pickAvatarColor('alice');
    const c2 = pickAvatarColor('alice');
    expect(c1).toBe(c2);
    expect(c1).toMatch(/^#[0-9a-fA-F]{6}$/);
  });
});

describe('Yjs templates & state summaries', () => {
  it('summarizes doc, pptx, and whiteboard templates accurately', () => {
    const doc = new Y.Doc();
    seedYDocFromTemplate(doc, 'doc', 'meeting-notes');
    const docSummary = summarizeYjsState(Y.encodeStateAsUpdate(doc), 'doc');
    expect(docSummary).toMatch(/^\d+ words?$/);

    const deck = new Y.Doc();
    seedYDocFromTemplate(deck, 'pptx', 'pitch-deck');
    expect(summarizeYjsState(Y.encodeStateAsUpdate(deck), 'pptx')).toBe('4 slides');

    const wb = new Y.Doc();
    seedYDocFromTemplate(wb, 'whiteboard', 'retro-board');
    expect(summarizeYjsState(Y.encodeStateAsUpdate(wb), 'whiteboard')).toMatch(/^\d+ objects?$/);
  });

  it('handles empty state summaries cleanly', () => {
    expect(summarizeYjsState(new Uint8Array(0), 'doc')).toBe('Empty document');
    expect(summarizeYjsState(new Uint8Array(0), 'pptx')).toBe('Empty deck');
    expect(summarizeYjsState(new Uint8Array(0), 'whiteboard')).toBe('Empty canvas');
  });
});

describe('Yjs wire protocol & RBAC helpers', () => {
  it('syncs two Y.Doc instances using CollabRoom wire framing', () => {
    const client = new Y.Doc();
    const server = new Y.Doc();
    client.getText('body').insert(0, 'Hello CollabStudio');

    // Client sends SyncStep1
    const s1Enc = encoding.createEncoder();
    encoding.writeVarUint(s1Enc, MSG_SYNC);
    syncProtocol.writeSyncStep1(s1Enc, server);
    const s1Frame = unwrapWireFrame(encoding.toUint8Array(s1Enc));
    expect(s1Frame?.type).toBe(MSG_SYNC);

    // Client replies with SyncStep2
    const s2Enc = encoding.createEncoder();
    encoding.writeVarUint(s2Enc, MSG_SYNC);
    const s1Dec = decoding.createDecoder(s1Frame!.payload);
    expect(decoding.readVarUint(s1Dec)).toBe(syncProtocol.messageYjsSyncStep1);
    syncProtocol.readSyncStep1(s1Dec, s2Enc, client);

    // Server applies SyncStep2
    const s2Frame = unwrapWireFrame(encoding.toUint8Array(s2Enc));
    const s2Dec = decoding.createDecoder(s2Frame!.payload);
    expect(decoding.readVarUint(s2Dec)).toBe(syncProtocol.messageYjsSyncStep2);
    const update = decoding.readVarUint8Array(s2Dec);
    Y.applyUpdate(server, update);

    expect(server.getText('body').toString()).toBe('Hello CollabStudio');
  });

  it('encodes awareness state removal on disconnect', () => {
    const docA = new Y.Doc();
    const docB = new Y.Doc();
    const awA = new awarenessProtocol.Awareness(docA);
    const awB = new awarenessProtocol.Awareness(docB);

    awA.setLocalState({ user: { name: 'Alice', color: '#1D4ED8' } });
    const addBytes = wrapWireFrame(
      MSG_AWARENESS,
      awarenessProtocol.encodeAwarenessUpdate(awA, [docA.clientID]),
    );
    const addFrame = unwrapWireFrame(addBytes);
    expect(addFrame?.type).toBe(MSG_AWARENESS);
    awarenessProtocol.applyAwarenessUpdate(awB, addFrame!.payload, 'test');
    expect(awB.getStates().has(docA.clientID)).toBe(true);

    // Simulate DO cleanupSocketAwareness
    awarenessProtocol.removeAwarenessStates(awA, [docA.clientID], 'ws-close');
    const rmBytes = wrapWireFrame(
      MSG_AWARENESS,
      awarenessProtocol.encodeAwarenessUpdate(awA, [docA.clientID]),
    );
    const rmFrame = unwrapWireFrame(rmBytes);
    awarenessProtocol.applyAwarenessUpdate(awB, rmFrame!.payload, 'test');
    expect(awB.getStates().has(docA.clientID)).toBe(false);
  });

  it('encodes and decodes room events including snapshot_restored', () => {
    const frame = encodeRoomEventFrame({
      type: 'snapshot_restored',
      snapshotId: 'snap-1',
      label: 'Initial draft',
      restoredBy: 'u1',
      restoredByName: 'Alice',
      timestamp: 123456,
    });
    expect(frame[0]).toBe(MSG_ROOM_EVENT);
    const unwrapped = unwrapWireFrame(frame);
    const decoded = decodeRoomEventPayload(unwrapped!.payload);
    expect(decoded).toEqual({
      type: 'snapshot_restored',
      snapshotId: 'snap-1',
      label: 'Initial draft',
      restoredBy: 'u1',
      restoredByName: 'Alice',
      timestamp: 123456,
    });
  });

  it('resolves RBAC privileges accurately', () => {
    expect(canEdit('owner')).toBe(true);
    expect(canEdit('editor')).toBe(true);
    expect(canEdit('commenter')).toBe(false);
    expect(canEdit('viewer')).toBe(false);

    expect(canComment('owner')).toBe(true);
    expect(canComment('editor')).toBe(true);
    expect(canComment('commenter')).toBe(true);
    expect(canComment('viewer')).toBe(false);

    expect(maxRole('viewer', 'editor')).toBe('editor');
    expect(maxRole('owner', 'viewer')).toBe('owner');
    expect(maxRole(null, 'viewer')).toBe('viewer');
  });

  it('generates 6-digit OTP codes and validates auth/org schemas', () => {
    for (let i = 0; i < 20; i++) {
      const code = generateOtpCode();
      expect(code).toMatch(/^\d{6}$/);
    }

    expect(VerifyEmailRequestSchema.safeParse({ email: 'alice@gmail.com', code: '123456' }).success).toBe(true);
    expect(VerifyEmailRequestSchema.safeParse({ code: '12' }).success).toBe(false);
    expect(ForgotPasswordRequestSchema.safeParse({ email: 'alice@gmail.com' }).success).toBe(true);
    expect(
      ResetPasswordRequestSchema.safeParse({
        email: 'alice@gmail.com',
        code: '654321',
        newPassword: 'NewPassword123!',
      }).success,
    ).toBe(true);
    expect(
      ResetPasswordRequestSchema.safeParse({
        email: 'alice@gmail.com',
        code: '654321',
        newPassword: 'short',
      }).success,
    ).toBe(false);
    expect(CreateOrganizationRequestSchema.safeParse({ name: 'Design Team' }).success).toBe(true);
    expect(CreateOrganizationRequestSchema.safeParse({ name: 'A' }).success).toBe(false);
  });
});

describe('system admin schemas and access guard', () => {
  it('validates AdminUpdateUserRequestSchema and SystemRoleSchema', () => {
    expect(SystemRoleSchema.safeParse('admin').success).toBe(true);
    expect(SystemRoleSchema.safeParse('user').success).toBe(true);
    expect(SystemRoleSchema.safeParse('superadmin').success).toBe(false);

    expect(AdminUpdateUserRequestSchema.safeParse({ systemRole: 'admin' }).success).toBe(true);
    expect(AdminUpdateUserRequestSchema.safeParse({ isSuspended: true }).success).toBe(true);
    expect(AdminUpdateUserRequestSchema.safeParse({ emailVerified: true }).success).toBe(true);
    expect(AdminUpdateUserRequestSchema.safeParse({}).success).toBe(false);
  });

  it('enforces requireAdmin for unauthenticated, non-admin, suspended, and admin callers', async () => {
    const now = Date.now();
    const createMockDb = (row: Record<string, unknown> | null) =>
      ({
        prepare: () => ({
          bind: () => ({
            first: async () => row,
            run: async () => ({ success: true, meta: { changes: 1 } }),
          }),
        }),
      }) as unknown as D1Database;

    const app = new Hono<AppContextEnv>();
    app.get('/admin-check', requireAdmin, (c) => c.json({ ok: true, role: c.get('user')?.systemRole }));

    // 1. Missing token -> 401
    const noTokenRes = await app.fetch(
      new Request('http://localhost/admin-check'),
      { DB: createMockDb(null) } as unknown as AppContextEnv['Bindings'],
    );
    expect(noTokenRes.status).toBe(401);

    const baseUserRow = {
      id: 'u1',
      email: 'user@example.com',
      username: 'regular',
      display_name: 'Regular User',
      avatar_color: '#1D4ED8',
      bio: '',
      email_verified: 1,
      is_guest: 0,
      auth_provider: 'local',
      system_role: 'user',
      is_suspended: 0,
      created_at: now,
      updated_at: now,
      session_id: 's1',
      session_expires_at: now + 60_000,
      session_last_seen_at: now,
    };

    // 2. Non-admin user -> 403
    const regularRes = await app.fetch(
      new Request('http://localhost/admin-check', {
        headers: { Authorization: 'Bearer regular-token' },
      }),
      { DB: createMockDb(baseUserRow) } as unknown as AppContextEnv['Bindings'],
    );
    expect(regularRes.status).toBe(403);

    // 3. Suspended admin -> 401 (session immediately revoked on resolveSessionUser)
    const suspendedRes = await app.fetch(
      new Request('http://localhost/admin-check', {
        headers: { Authorization: 'Bearer suspended-token' },
      }),
      {
        DB: createMockDb({ ...baseUserRow, system_role: 'admin', is_suspended: 1 }),
      } as unknown as AppContextEnv['Bindings'],
    );
    expect(suspendedRes.status).toBe(401);

    // 4. Active admin -> 200
    const adminRes = await app.fetch(
      new Request('http://localhost/admin-check', {
        headers: { Authorization: 'Bearer admin-token' },
      }),
      {
        DB: createMockDb({ ...baseUserRow, system_role: 'admin', is_suspended: 0 }),
      } as unknown as AppContextEnv['Bindings'],
    );
    expect(adminRes.status).toBe(200);
    const body = (await adminRes.json()) as { ok: boolean; role: string };
    expect(body).toEqual({ ok: true, role: 'admin' });

    // 5. Unverified non-guest user -> 403 on requireAuth, while guest user -> 200
    const authApp = new Hono<AppContextEnv>();
    authApp.get('/protected', requireAuth, (c) => c.json({ ok: true }));

    const unverifiedRes = await authApp.fetch(
      new Request('http://localhost/protected', {
        headers: { Authorization: 'Bearer unverified-token' },
      }),
      {
        DB: createMockDb({ ...baseUserRow, email_verified: 0, is_guest: 0 }),
      } as unknown as AppContextEnv['Bindings'],
    );
    expect(unverifiedRes.status).toBe(403);

    const guestRes = await authApp.fetch(
      new Request('http://localhost/protected', {
        headers: { Authorization: 'Bearer guest-token' },
      }),
      {
        DB: createMockDb({ ...baseUserRow, email_verified: 0, is_guest: 1 }),
      } as unknown as AppContextEnv['Bindings'],
    );
    expect(guestRes.status).toBe(200);
  });
});

describe('password-protected share links', () => {
  const DOC_ID = 'doc-1';
  const TOKEN = 'share-token';
  const HASH = 'stored-hash';

  const createDb = (overrides: Record<string, unknown> = {}, directRole: string | null = null) => {
    const doc = {
      id: DOC_ID,
      title: 'Protected',
      type: 'doc',
      owner_id: 'owner-1',
      org_id: null,
      share_mode: 'viewer',
      share_token: TOKEN,
      share_password_hash: HASH,
      share_password_salt: 'salt',
      share_expires_at: null,
      deleted_at: null,
      created_at: 1,
      updated_at: 1,
      last_opened_at: 1,
      ...overrides,
    };
    return {
      prepare: (sql: string) => ({
        bind: () => ({
          first: async () => {
            if (sql.includes('FROM document_permissions WHERE')) {
              return directRole ? { role: directRole } : null;
            }
            if (sql.includes('share_password_hash IS NOT NULL')) {
              return doc.share_password_hash ? { share_expires_at: null } : null;
            }
            return sql.includes('FROM documents d') ? doc : null;
          },
          all: async () => ({ results: [] }),
          run: async () => ({ success: true, meta: { changes: 1 } }),
        }),
      }),
    } as unknown as D1Database;
  };

  it('grants the share role only with a proof for the current password', async () => {
    const proof = await computeShareUnlockProof(DOC_ID, HASH);
    const resolve = (db: D1Database, shareUnlockProof?: string | null, userId: string | null = null) =>
      resolveDocumentAccess(db, DOC_ID, userId, { shareToken: TOKEN, shareUnlockProof });

    expect(await resolve(createDb())).toBeNull();
    expect(await resolve(createDb(), 'wrong')).toBeNull();
    expect((await resolve(createDb(), proof))?.role).toBe('viewer');

    // Changing the password invalidates earlier unlocks
    expect(await resolve(createDb({ share_password_hash: 'new-hash' }), proof)).toBeNull();

    // Links without a password and direct permissions keep working
    expect((await resolve(createDb({ share_password_hash: null })))?.role).toBe('viewer');
    expect((await resolve(createDb({}, 'editor'), null, 'member-1'))?.role).toBe('editor');
  });

  it('blocks every share-token read route until the link is unlocked', async () => {
    const app = new Hono<AppContextEnv>();
    for (const routes of [documentRoutes, snapshotRoutes, chatRoutes, commentRoutes]) {
      app.route('/api/documents', routes);
    }
    const proof = await computeShareUnlockProof(DOC_ID, HASH);
    const get = (path: string, cookie?: string) =>
      app.fetch(
        new Request(`http://localhost/api/documents/${DOC_ID}${path}?shareToken=${TOKEN}`, {
          headers: cookie ? { Cookie: cookie } : {},
        }),
        { DB: createDb() } as unknown as AppContextEnv['Bindings'],
      );
    const unlockCookie = `${shareUnlockCookieName(DOC_ID)}=${proof}`;

    const locked = await get('');
    expect(locked.status).toBe(403);
    expect(((await locked.json()) as { code: string }).code).toBe('SHARE_PASSWORD_REQUIRED');
    for (const path of ['/snapshots', '/chat', '/comments']) {
      expect((await get(path)).status, path).toBe(404);
      expect((await get(path, unlockCookie)).status, path).toBe(200);
    }
    expect((await get('', unlockCookie)).status).toBe(200);
  });
});

describe('uploaded file names', () => {
  it('removes path parts, control characters and direction overrides', () => {
    expect(cleanFileName('../../etc/passwd')).toBe('.._.._etc_passwd');
    expect(cleanFileName('a\r\nb\u202Efdp.exe')).toBe('abfdp.exe');
    expect(cleanFileName(' \n ')).toBe('');
    expect(Array.from(cleanFileName('đ'.repeat(500)))).toHaveLength(180);
  });

  it('keeps Vietnamese names and cannot break out of the header', () => {
    const header = attachmentHeader('Bài "1".pdf');
    expect(header).toBe(
      `attachment; filename="B_i _1_.pdf"; filename*=UTF-8''B%C3%A0i%20%221%22.pdf`,
    );
  });
});
