import { DurableObject } from 'cloudflare:workers';
import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';
import * as syncProtocol from 'y-protocols/sync';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as Y from 'yjs';
import {
  canEdit,
  encodeRoomEventFrame,
  MSG_ACK,
  MSG_AWARENESS,
  MSG_ROOM_EVENT,
  MSG_SYNC,
  unwrapWireFrame,
  WS_CLOSE_DOCUMENT_DELETED,
  wrapWireFrame,
  type Role,
  type RoomEvent,
  FrameJoiner,
  splitFrame,
} from '@collabstudio/shared';
import type { Env } from './env';
import { base64ToBytes, bytesToBase64, toUint8Array } from './lib/crypto';

const COMPACTION_THRESHOLD = 50;
const MAX_TRACKED_AWARENESS_IDS = 16;
const TOUCH_INTERVAL_MS = 30_000;

interface SocketAttachment {
  userId: string;
  userName: string;
  userColor: string;
  role: Role;
  awarenessClientIds: number[];
  documentId: string;
  /** Restore epoch of the client's local copy; frames from an older epoch are dropped. */
  epoch: number;
}

function normalizeRole(raw: string | null): Role {
  if (raw === 'owner' || raw === 'editor' || raw === 'commenter' || raw === 'viewer') {
    return raw;
  }
  return 'viewer';
}

function getAttachment(ws: WebSocket): SocketAttachment {
  try {
    const raw = ws.deserializeAttachment() as Partial<SocketAttachment> | null;
    if (raw && typeof raw === 'object') {
      return {
        userId: typeof raw.userId === 'string' ? raw.userId : 'anonymous',
        userName: typeof raw.userName === 'string' ? raw.userName : 'Guest',
        userColor: typeof raw.userColor === 'string' ? raw.userColor : '#1D4ED8',
        role: normalizeRole(typeof raw.role === 'string' ? raw.role : null),
        awarenessClientIds: Array.isArray(raw.awarenessClientIds)
          ? raw.awarenessClientIds.filter((n): n is number => typeof n === 'number')
          : [],
        documentId: typeof raw.documentId === 'string' ? raw.documentId : '',
        epoch: typeof raw.epoch === 'number' ? raw.epoch : 0,
      };
    }
  } catch {
    // Fall back to safe read-only defaults
  }
  return {
    userId: 'anonymous',
    userName: 'Guest',
    userColor: '#1D4ED8',
    role: 'viewer',
    awarenessClientIds: [],
    documentId: '',
    epoch: 0,
  };
}

/**
 * CollabRoom Durable Object (SQLite storage + WebSocket Hibernation API).
 * Cloudflare Workers Free Tier compatible.
 */
export class CollabRoom extends DurableObject<Env> {
  private ydoc: Y.Doc | null = null;
  private awareness: awarenessProtocol.Awareness | null = null;
  private epoch: number | null = null;
  private joiners = new WeakMap<WebSocket, FrameJoiner>();
  private destroyed = false;
  private lastTouchAt = 0;
  private touchPending = false;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS yjs_updates (
          seq INTEGER PRIMARY KEY AUTOINCREMENT,
          data BLOB NOT NULL,
          created_at INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS room_meta (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL
        );
      `);
    });
  }

  private getMeta(key: string): string | null {
    const rows = this.ctx.storage.sql
      .exec<{ value: string }>('SELECT value FROM room_meta WHERE key = ?', key)
      .toArray();
    return rows[0]?.value ?? null;
  }

  private setMeta(key: string, value: string): void {
    this.ctx.storage.sql.exec(
      'INSERT INTO room_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      key,
      value,
    );
  }

  /** How many times this room was restored. A local copy from another epoch must not be merged. */
  private getEpoch(): number {
    if (this.epoch === null) {
      this.epoch = Number(this.getMeta('epoch') ?? 0);
    }
    return this.epoch;
  }

  /**
   * Content lives in this room, so D1 does not know a document was edited.
   * Record it there at most once per TOUCH_INTERVAL_MS, plus once when an editor leaves.
   */
  private touchDocument(documentId: string, force = false): void {
    if (!documentId) return;
    const now = Date.now();
    if (!force && now - this.lastTouchAt < TOUCH_INTERVAL_MS) {
      this.touchPending = true;
      return;
    }
    this.lastTouchAt = now;
    this.touchPending = false;
    this.ctx.waitUntil(
      this.env.DB.prepare('UPDATE documents SET updated_at = ? WHERE id = ? AND updated_at < ?')
        .bind(now, documentId, now)
        .run()
        .catch((err: unknown) => console.error('[collab-room:touch:error]', err)),
    );
  }

  private getDoc(): Y.Doc {
    if (!this.ydoc) {
      const doc = new Y.Doc();
      const rows = this.ctx.storage.sql
        .exec<{ data: ArrayBuffer }>('SELECT data FROM yjs_updates ORDER BY seq ASC')
        .toArray();
      for (const row of rows) {
        const bytes = toUint8Array(row.data);
        if (bytes.byteLength > 0) {
          try {
            Y.applyUpdate(doc, bytes, 'storage');
          } catch (err) {
            console.error('[collab-room:hydrate:error]', err);
          }
        }
      }
      this.ydoc = doc;
      this.awareness = new awarenessProtocol.Awareness(doc);
    }
    return this.ydoc;
  }

  private getAwareness(): awarenessProtocol.Awareness {
    this.getDoc();
    if (!this.awareness) {
      this.awareness = new awarenessProtocol.Awareness(this.ydoc!);
    }
    return this.awareness;
  }

  private persistUpdate(update: Uint8Array): void {
    const now = Date.now();
    this.ctx.storage.sql.exec(
      'INSERT INTO yjs_updates (data, created_at) VALUES (?, ?)',
      update,
      now,
    );

    const countRow = this.ctx.storage.sql
      .exec<{ count: number }>('SELECT COUNT(*) AS count FROM yjs_updates')
      .one();
    if (Number(countRow?.count ?? 0) > COMPACTION_THRESHOLD) {
      this.compactStorage(now);
    }
  }

  private compactStorage(now = Date.now()): void {
    const doc = this.getDoc();
    const merged = Y.encodeStateAsUpdate(doc);
    try {
      // All or nothing: a state above the 2 MB row limit must not cost us the stored updates
      this.ctx.storage.transactionSync(() => {
        this.ctx.storage.sql.exec('DELETE FROM yjs_updates');
        if (merged.byteLength > 0) {
          this.ctx.storage.sql.exec(
            'INSERT INTO yjs_updates (data, created_at) VALUES (?, ?)',
            merged,
            now,
          );
        }
      });
    } catch (err) {
      console.error('[collab-room:compact:error]', merged.byteLength, err);
    }
  }

  /** Send a frame of any size. Throws when the socket is closed. */
  private send(ws: WebSocket, frame: Uint8Array): void {
    for (const message of splitFrame(frame)) ws.send(message);
  }

  private broadcast(data: Uint8Array, exclude?: WebSocket): void {
    for (const ws of this.ctx.getWebSockets()) {
      if (exclude && ws === exclude) continue;
      try {
        this.send(ws, data);
      } catch {
        // Ignore sockets that are already closing/closed
      }
    }
  }

  private encodeRoomEventRaw(event: Record<string, unknown>): Uint8Array {
    const payload = new TextEncoder().encode(JSON.stringify(event));
    const frame = new Uint8Array(1 + payload.byteLength);
    frame[0] = MSG_ROOM_EVENT;
    frame.set(payload, 1);
    return frame;
  }

  private sendInitialSync(ws: WebSocket): void {
    const doc = this.getDoc();
    const awareness = this.getAwareness();

    const syncEncoder = encoding.createEncoder();
    encoding.writeVarUint(syncEncoder, MSG_SYNC);
    syncProtocol.writeSyncStep1(syncEncoder, doc);
    try {
      this.send(ws, encoding.toUint8Array(syncEncoder));
    } catch {
      return;
    }

    const clientIds = Array.from(awareness.getStates().keys());
    if (clientIds.length > 0) {
      const awPayload = awarenessProtocol.encodeAwarenessUpdate(awareness, clientIds);
      try {
        this.send(ws, wrapWireFrame(MSG_AWARENESS, awPayload));
      } catch {
        // Ignore closed socket
      }
    }
  }

  /** The client's copy predates a restore: replace it instead of merging it back in. */
  private sendStaleCopyReset(ws: WebSocket): void {
    let info: Record<string, unknown> = {};
    try {
      info = JSON.parse(this.getMeta('last_restore') ?? '{}') as Record<string, unknown>;
    } catch {
      // Fall back to the generic labels below
    }
    try {
      this.send(
        ws,
        this.encodeRoomEventRaw({
          snapshotId: '',
          label: 'Snapshot',
          restoredBy: 'system',
          restoredByName: 'Collaborator',
          timestamp: Date.now(),
          ...info,
          type: 'snapshot_restored',
          epoch: this.getEpoch(),
          whileAway: true,
          stateBase64: bytesToBase64(Y.encodeStateAsUpdate(this.getDoc())),
        }),
      );
    } catch {
      // Ignore closed socket
    }
  }

  private cleanupSocketAwareness(ws: WebSocket): void {
    const att = getAttachment(ws);
    if (att.awarenessClientIds.length === 0) return;

    const awareness = this.getAwareness();
    // After a restore or hibernation the room may no longer know these ids, and encoding an unknown id throws
    const knownIds = att.awarenessClientIds.filter((id) => awareness.meta.has(id));
    if (knownIds.length > 0) {
      awarenessProtocol.removeAwarenessStates(awareness, knownIds, 'ws-close');
      const awPayload = awarenessProtocol.encodeAwarenessUpdate(awareness, knownIds);
      this.broadcast(wrapWireFrame(MSG_AWARENESS, awPayload), ws);
    }

    att.awarenessClientIds = [];
    try {
      ws.serializeAttachment(att);
    } catch {
      // Ignore if socket already disposed
    }
  }

  async fetch(request: Request): Promise<Response> {
    if (this.destroyed) {
      return Response.json({ error: 'Document deleted' }, { status: 410 });
    }
    const url = new URL(request.url);

    // WebSocket Upgrade
    if (request.headers.get('Upgrade')?.toLowerCase() === 'websocket') {
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);

      const currentEpoch = this.getEpoch();
      const rawEpoch = url.searchParams.get('epoch');
      const clientEpoch = rawEpoch ? Number(rawEpoch) : currentEpoch;

      const attachment: SocketAttachment = {
        userId: request.headers.get('X-User-Id') ?? 'anonymous',
        userName: request.headers.get('X-User-Name') ?? 'Guest',
        userColor: request.headers.get('X-User-Color') ?? '#1D4ED8',
        role: normalizeRole(request.headers.get('X-User-Role')),
        awarenessClientIds: [],
        documentId: request.headers.get('X-Document-Id') ?? '',
        epoch: clientEpoch,
      };

      this.ctx.acceptWebSocket(server);
      server.serializeAttachment(attachment);
      if (clientEpoch === currentEpoch) {
        server.send(encodeRoomEventFrame({ type: 'room_state', epoch: currentEpoch }));
        this.sendInitialSync(server);
      } else {
        this.sendStaleCopyReset(server);
      }

      return new Response(null, { status: 101, webSocket: client });
    }

    // Internal: return current Yjs binary state
    if (url.pathname === '/internal/state' && request.method === 'GET') {
      const state = Y.encodeStateAsUpdate(this.getDoc());
      return new Response(state, {
        status: 200,
        headers: { 'Content-Type': 'application/octet-stream' },
      });
    }

    // Internal: seed initial Yjs state only if room storage is empty
    if (url.pathname === '/internal/seed' && request.method === 'POST') {
      const countRow = this.ctx.storage.sql
        .exec<{ count: number }>('SELECT COUNT(*) AS count FROM yjs_updates')
        .one();
      if (Number(countRow?.count ?? 0) > 0) {
        return Response.json({ ok: true, seeded: false, reason: 'already_initialized' });
      }

      const bytes = new Uint8Array(await request.arrayBuffer());
      if (bytes.byteLength > 0) {
        const doc = this.getDoc();
        Y.applyUpdate(doc, bytes, 'seed');
        this.ctx.storage.sql.exec(
          'INSERT INTO yjs_updates (data, created_at) VALUES (?, ?)',
          bytes,
          Date.now(),
        );
      }
      return Response.json({ ok: true, seeded: true });
    }

    // Internal: replace authoritative Yjs state from snapshot & broadcast to all clients
    if (url.pathname === '/internal/restore' && request.method === 'POST') {
      const contentType = request.headers.get('Content-Type') ?? '';
      let bytes: Uint8Array = new Uint8Array(0);
      let stateBase64 = '';
      let snapshotId = '';
      let label = 'Snapshot';
      let restoredBy = 'system';
      let restoredByName = 'Collaborator';

      if (contentType.includes('application/json')) {
        const body = (await request.json()) as {
          stateBase64?: string;
          snapshotId?: string;
          label?: string;
          restoredBy?: string;
          restoredByName?: string;
        };
        stateBase64 = body.stateBase64 ?? '';
        bytes = stateBase64 ? base64ToBytes(stateBase64) : new Uint8Array(0);
        snapshotId = body.snapshotId ?? '';
        label = body.label ?? 'Snapshot';
        restoredBy = body.restoredBy ?? 'system';
        restoredByName = body.restoredByName ?? 'Collaborator';
      } else {
        bytes = new Uint8Array(await request.arrayBuffer());
        stateBase64 = bytesToBase64(bytes);
      }

      const now = Date.now();
      const freshDoc = new Y.Doc();
      if (bytes.byteLength > 0) {
        Y.applyUpdate(freshDoc, bytes, 'restore');
      }

      this.ctx.storage.sql.exec('DELETE FROM yjs_updates');
      if (bytes.byteLength > 0) {
        this.ctx.storage.sql.exec(
          'INSERT INTO yjs_updates (data, created_at) VALUES (?, ?)',
          bytes,
          now,
        );
      }

      this.ydoc = freshDoc;
      this.awareness = new awarenessProtocol.Awareness(freshDoc);

      const epoch = this.getEpoch() + 1;
      this.epoch = epoch;
      this.setMeta('epoch', String(epoch));
      const restoreInfo = { snapshotId, label, restoredBy, restoredByName, timestamp: now };
      this.setMeta('last_restore', JSON.stringify(restoreInfo));

      const frame = this.encodeRoomEventRaw({
        ...restoreInfo,
        type: 'snapshot_restored',
        epoch,
        stateBase64,
      });
      this.broadcast(frame);

      return Response.json({ ok: true, restoredAt: now });
    }

    // Internal: the document was permanently deleted, so drop its content and every connection
    if (url.pathname === '/internal/destroy' && request.method === 'POST') {
      this.destroyed = true;
      this.broadcast(encodeRoomEventFrame({ type: 'document_deleted', timestamp: Date.now() }));
      for (const ws of this.ctx.getWebSockets()) {
        try {
          ws.close(WS_CLOSE_DOCUMENT_DELETED, 'Document deleted');
        } catch {
          // Ignore already closed socket
        }
      }
      this.ydoc = null;
      this.awareness = null;
      await this.ctx.storage.deleteAll();
      return Response.json({ ok: true });
    }

    // Internal: broadcast a typed RoomEvent (and enforce live role changes)
    if (url.pathname === '/internal/broadcast' && request.method === 'POST') {
      const event = (await request.json()) as RoomEvent;
      const frame = encodeRoomEventFrame(event);

      if (event.type === 'role_changed') {
        for (const ws of this.ctx.getWebSockets()) {
          const att = getAttachment(ws);
          if (att.userId !== event.userId) {
            try {
              this.send(ws, frame);
            } catch {
              // Ignore closed socket
            }
            continue;
          }

          try {
            this.send(ws, frame);
          } catch {
            // Ignore closed socket
          }

          if (event.role === null) {
            this.cleanupSocketAwareness(ws);
            try {
              ws.close(4003, 'Access revoked');
            } catch {
              // Ignore already closed socket
            }
          } else {
            att.role = event.role;
            try {
              ws.serializeAttachment(att);
            } catch {
              // Ignore
            }
          }
        }
        return Response.json({ ok: true });
      }

      this.broadcast(frame);
      return Response.json({ ok: true });
    }

    return Response.json({ error: 'Not found' }, { status: 404 });
  }

  async webSocketMessage(ws: WebSocket, message: ArrayBuffer | string): Promise<void> {
    if (typeof message === 'string') {
      // Text frames are not used for the binary Yjs protocol.
      return;
    }

    let joiner = this.joiners.get(ws);
    if (!joiner) {
      joiner = new FrameJoiner();
      this.joiners.set(ws, joiner);
    }
    const bytes = joiner.add(new Uint8Array(message));
    const frame = bytes && unwrapWireFrame(bytes);
    if (!frame) return;

    const att = getAttachment(ws);
    if (this.destroyed || att.epoch !== this.getEpoch()) return;

    if (frame.type === MSG_SYNC) {
      const doc = this.getDoc();
      const decoder = decoding.createDecoder(frame.payload);
      let syncMsgType: number;
      try {
        syncMsgType = decoding.readVarUint(decoder);
      } catch {
        return;
      }

      if (syncMsgType === syncProtocol.messageYjsSyncStep1) {
        const replyEncoder = encoding.createEncoder();
        encoding.writeVarUint(replyEncoder, MSG_SYNC);
        syncProtocol.readSyncStep1(decoder, replyEncoder, doc);
        try {
          this.send(ws, encoding.toUint8Array(replyEncoder));
        } catch {
          // Ignore closed socket
        }
        return;
      }

      if (
        syncMsgType === syncProtocol.messageYjsSyncStep2 ||
        syncMsgType === syncProtocol.messageYjsUpdate
      ) {
        // Server-enforced RBAC: viewers and commenters are strictly read-only.
        if (!canEdit(att.role)) {
          return;
        }

        let update: Uint8Array;
        try {
          update = decoding.readVarUint8Array(decoder);
        } catch {
          return;
        }
        if (update.byteLength === 0) return;

        let applied = false;
        const onUpdate = () => {
          applied = true;
        };
        doc.on('update', onUpdate);
        try {
          Y.applyUpdate(doc, update, 'ws-client');
        } catch (err) {
          console.error('[collab-room:apply:error]', err);
          return;
        } finally {
          doc.off('update', onUpdate);
        }

        if (applied) {
          this.persistUpdate(update);
          this.touchDocument(att.documentId);

          const broadcastEncoder = encoding.createEncoder();
          encoding.writeVarUint(broadcastEncoder, MSG_SYNC);
          syncProtocol.writeUpdate(broadcastEncoder, update);
          this.broadcast(encoding.toUint8Array(broadcastEncoder), ws);
        }

        // Confirm that the update is stored. The output gate holds this frame until the SQLite
        // write is durable. An update still waiting for missing parts is not stored, so no ack.
        if (applied || !doc.store.pendingStructs) {
          try {
            this.send(ws, wrapWireFrame(MSG_ACK, new Uint8Array(0)));
          } catch {
            // Ignore closed socket
          }
        }
        return;
      }
      return;
    }

    if (frame.type === MSG_AWARENESS) {
      const awareness = this.getAwareness();
      const awarenessUpdate = frame.payload;
      if (awarenessUpdate.byteLength === 0) return;

      const addedOrUpdated = new Set<number>();
      const removed = new Set<number>();
      const onAwarenessUpdate = (changes: {
        added: number[];
        updated: number[];
        removed: number[];
      }) => {
        for (const id of changes.added) addedOrUpdated.add(id);
        for (const id of changes.updated) addedOrUpdated.add(id);
        for (const id of changes.removed) removed.add(id);
      };

      awareness.on('update', onAwarenessUpdate);
      try {
        awarenessProtocol.applyAwarenessUpdate(awareness, awarenessUpdate, ws);
      } catch {
        return;
      } finally {
        awareness.off('update', onAwarenessUpdate);
      }

      if (addedOrUpdated.size > 0 || removed.size > 0) {
        const nextIds = new Set(att.awarenessClientIds);
        let changed = false;
        for (const id of removed) {
          if (nextIds.delete(id)) changed = true;
        }
        for (const id of addedOrUpdated) {
          if (!nextIds.has(id) && nextIds.size < MAX_TRACKED_AWARENESS_IDS) {
            nextIds.add(id);
            changed = true;
          }
        }
        if (changed) {
          att.awarenessClientIds = Array.from(nextIds);
          try {
            ws.serializeAttachment(att);
          } catch {
            // Ignore
          }
        }
      }

      this.broadcast(bytes, ws);
    }
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    if (this.destroyed) return;
    if (this.touchPending) this.touchDocument(getAttachment(ws).documentId, true);
    this.cleanupSocketAwareness(ws);
    try {
      ws.close(code, reason);
    } catch {
      // Already closed
    }
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    if (this.destroyed) return;
    if (this.touchPending) this.touchDocument(getAttachment(ws).documentId, true);
    this.cleanupSocketAwareness(ws);
    try {
      ws.close(1011, 'WebSocket error');
    } catch {
      // Already closed
    }
  }
}
