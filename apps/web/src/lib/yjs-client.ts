import { useEffect, useMemo, useRef, useState } from 'react';
import * as Y from 'yjs';
import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';
import * as syncProtocol from 'y-protocols/sync';
import * as awarenessProtocol from 'y-protocols/awareness';
import { IndexeddbPersistence } from 'y-indexeddb';
import {
  MSG_ACK,
  MSG_AWARENESS,
  MSG_ROOM_EVENT,
  MSG_SYNC,
  canEdit,
  decodeRoomEventPayload,
  FrameJoiner,
  splitFrame,
  unwrapWireFrame,
  WS_CLOSE_DOCUMENT_DELETED,
  wrapWireFrame,
  type Role,
  type RoomEvent,
} from '@collabstudio/shared';

export type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting' | 'offline';

export interface AwarenessUser {
  clientId: number;
  id: string;
  name: string;
  color: string;
  role?: Role;
  activeSlideIndex?: number;
  selectionIds?: string[];
  cursor?: { x: number; y: number } | null;
}

/**
 * Minimal provider surface compatible with TipTap CollaborationCursor
 * (`@tiptap/extension-collaboration-cursor`) plus room metadata.
 */
export interface YjsRoomProvider {
  readonly awareness: awarenessProtocol.Awareness;
  readonly doc: Y.Doc;
  readonly documentId: string;
  readonly status: ConnectionStatus;
  readonly synced: boolean;
}

export interface UseYjsRoomOptions {
  documentId: string;
  token?: string | null;
  shareToken?: string | null;
  user: {
    id: string;
    name: string;
    color: string;
  };
  role: Role;
  onRoomEvent?: (event: RoomEvent) => void;
}

export interface UseYjsRoomResult {
  ydoc: Y.Doc;
  provider: YjsRoomProvider;
  awareness: awarenessProtocol.Awareness;
  status: ConnectionStatus;
  synced: boolean;
  /** True while the server has not confirmed storing the latest local edits. */
  saving: boolean;
  offlineReady: boolean;
  collaborators: AwarenessUser[];
  lastEvent: RoomEvent | null;
}

interface RoomSession {
  documentId: string;
  ydoc: Y.Doc;
  awareness: awarenessProtocol.Awareness;
  generation: number;
  restored: boolean;
  /** Restore epoch this copy came from; null until the local copy or the server tells us. */
  epoch: number | null;
}

interface RawSnapshotRestoredEvent {
  type: 'snapshot_restored';
  snapshotId?: string;
  label?: string;
  restoredBy?: string;
  restoredByName?: string;
  timestamp?: number;
  stateBase64?: string;
  epoch?: number;
  whileAway?: boolean;
}

const textDecoder = new TextDecoder();
const MAX_BACKOFF_MS = 10_000;
const BASE_BACKOFF_MS = 1_000;
const EPOCH_KEY = 'epoch';
/** How long an edit may stay unconfirmed before the status changes to "Saving". */
const SAVING_LABEL_DELAY_MS = 300;
/** Connect anyway if the browser never opens IndexedDB (blocked or unavailable). */
const LOCAL_COPY_TIMEOUT_MS = 3_000;

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function getIdbKey(documentId: string): string {
  return `collabstudio-room-${documentId}`;
}

function buildWsUrl(
  documentId: string,
  epoch: number | null,
  token?: string | null,
  shareToken?: string | null,
): string {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const params = new URLSearchParams();
  params.set('token', token ?? '');
  if (shareToken) {
    params.set('shareToken', shareToken);
  }
  if (epoch !== null) {
    params.set('epoch', String(epoch));
  }
  return `${protocol}//${window.location.host}/ws/rooms/${encodeURIComponent(documentId)}?${params.toString()}`;
}

function extractCollaborators(
  awareness: awarenessProtocol.Awareness,
  fallbackUser: { id: string; name: string; color: string; role: Role },
): AwarenessUser[] {
  const result: AwarenessUser[] = [];
  const states = awareness.getStates();

  states.forEach((rawState, clientId) => {
    if (!rawState || typeof rawState !== 'object') return;
    const state = rawState as Record<string, unknown>;
    const nested =
      state.user && typeof state.user === 'object'
        ? (state.user as Record<string, unknown>)
        : null;

    const id =
      (typeof nested?.id === 'string' && nested.id) ||
      (typeof state.id === 'string' && state.id) ||
      (clientId === awareness.doc.clientID ? fallbackUser.id : '');

    const name =
      (typeof nested?.name === 'string' && nested.name) ||
      (typeof state.name === 'string' && state.name) ||
      (clientId === awareness.doc.clientID ? fallbackUser.name : '');

    if (!id && !name) return;

    const color =
      (typeof nested?.color === 'string' && nested.color) ||
      (typeof state.color === 'string' && state.color) ||
      (clientId === awareness.doc.clientID ? fallbackUser.color : '#64748B');

    const roleValue = nested?.role ?? state.role;
    const role =
      roleValue === 'owner' ||
      roleValue === 'editor' ||
      roleValue === 'commenter' ||
      roleValue === 'viewer'
        ? roleValue
        : undefined;

    const activeSlideIndex =
      typeof state.activeSlideIndex === 'number' ? state.activeSlideIndex : undefined;

    const selectionIds = Array.isArray(state.selectionIds)
      ? state.selectionIds.filter((s): s is string => typeof s === 'string')
      : undefined;

    let cursor: { x: number; y: number } | null | undefined = undefined;
    if (state.cursor === null) {
      cursor = null;
    } else if (
      state.cursor &&
      typeof state.cursor === 'object' &&
      typeof (state.cursor as { x?: unknown }).x === 'number' &&
      typeof (state.cursor as { y?: unknown }).y === 'number'
    ) {
      cursor = {
        x: (state.cursor as { x: number }).x,
        y: (state.cursor as { y: number }).y,
      };
    }

    result.push({
      clientId,
      id: id || `client-${clientId}`,
      name: name || 'Collaborator',
      color,
      role,
      activeSlideIndex,
      selectionIds,
      cursor,
    });
  });

  // Ensure local user is always represented immediately
  if (!result.some((u) => u.clientId === awareness.doc.clientID)) {
    result.unshift({
      clientId: awareness.doc.clientID,
      id: fallbackUser.id,
      name: fallbackUser.name,
      color: fallbackUser.color,
      role: fallbackUser.role,
    });
  }

  return result;
}

function createRoomSession(
  documentId: string,
  generation: number,
  initialState?: Uint8Array,
  epoch: number | null = null,
): RoomSession {
  const ydoc = new Y.Doc();
  if (initialState && initialState.byteLength > 0) {
    Y.applyUpdate(ydoc, initialState, 'restore');
  }
  const awareness = new awarenessProtocol.Awareness(ydoc);
  return {
    documentId,
    ydoc,
    awareness,
    generation,
    restored: Boolean(initialState),
    epoch,
  };
}

/**
 * Real-time & offline-first Yjs room hook.
 *
 * Manages:
 * - Local `Y.Doc` + `Awareness` lifecycle (including clean replacement on snapshot restore)
 * - `y-indexeddb` offline persistence with seamless CRDT merge on reconnect
 * - Binary WebSocket protocol matching `CollabRoom` Durable Object (MSG_SYNC / MSG_AWARENESS / MSG_ROOM_EVENT)
 * - Exponential backoff reconnection & browser online/offline listeners
 */
export function useYjsRoom(options: UseYjsRoomOptions): UseYjsRoomResult {
  const { documentId, token, shareToken, user, role, onRoomEvent } = options;

  const [session, setSession] = useState<RoomSession>(() => createRoomSession(documentId, 0));
  const [status, setStatus] = useState<ConnectionStatus>(() =>
    typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'connecting',
  );
  const [synced, setSynced] = useState(false);
  const [saving, setSaving] = useState(false);
  const [offlineReady, setOfflineReady] = useState(false);
  const [lastEvent, setLastEvent] = useState<RoomEvent | null>(null);
  const [collaborators, setCollaborators] = useState<AwarenessUser[]>(() => [
    {
      clientId: session.ydoc.clientID,
      id: user.id,
      name: user.name,
      color: user.color,
      role,
    },
  ]);

  // Keep latest callbacks/values accessible in long-lived WS listeners without reconnecting
  const roleRef = useRef<Role>(role);
  const userRef = useRef(user);
  const onRoomEventRef = useRef(onRoomEvent);
  const generationRef = useRef(0);
  const persistenceRef = useRef<IndexeddbPersistence | null>(null);

  roleRef.current = role;
  userRef.current = user;
  onRoomEventRef.current = onRoomEvent;

  // Recreate session when documentId changes
  useEffect(() => {
    setSession((prev) => {
      if (prev.documentId === documentId) return prev;
      generationRef.current += 1;
      setSynced(false);
      setOfflineReady(false);
      setLastEvent(null);
      return createRoomSession(documentId, generationRef.current);
    });
  }, [documentId]);

  const activeSession = session.documentId === documentId ? session : session;
  const { ydoc, awareness } = activeSession;

  // Keep local awareness identity in sync (use setLocalState instead of
  // setLocalStateField because y-protocols ignores setLocalStateField when null)
  useEffect(() => {
    const existing = awareness.getLocalState();
    const base =
      existing && typeof existing === 'object' ? (existing as Record<string, unknown>) : {};
    awareness.setLocalState({
      ...base,
      user: {
        id: user.id,
        name: user.name,
        color: user.color,
        role,
      },
    });
    setCollaborators(
      extractCollaborators(awareness, {
        id: user.id,
        name: user.name,
        color: user.color,
        role,
      }),
    );
  }, [awareness, user.id, user.name, user.color, role]);

  // Main persistence + WebSocket lifecycle
  useEffect(() => {
    if (!documentId || activeSession.documentId !== documentId) return;

    let disposed = false;
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let reconnectAttempt = 0;
    let epoch = activeSession.epoch;
    // Sync updates sent but not yet confirmed by the server on the current connection
    let unconfirmed = 0;
    let savingTimer: number | null = null;

    const setUnconfirmed = (count: number) => {
      unconfirmed = Math.max(0, count);
      if (unconfirmed > 0) {
        if (savingTimer === null) {
          savingTimer = window.setTimeout(() => setSaving(true), SAVING_LABEL_DELAY_MS);
        }
        return;
      }
      if (savingTimer !== null) {
        window.clearTimeout(savingTimer);
        savingTimer = null;
      }
      setSaving(false);
    };

    setUnconfirmed(0);
    setSynced(false);
    setOfflineReady(false);

    // 1. Offline-first IndexedDB persistence
    const dbKey = getIdbKey(documentId);
    const persistence = new IndexeddbPersistence(dbKey, ydoc);
    persistenceRef.current = persistence;

    const rememberEpoch = (next: number) => {
      epoch = next;
      void persistence.set(EPOCH_KEY, next).catch(() => {
        // Without IndexedDB there is no local copy that could go stale
      });
    };

    // The server must know which epoch our copy belongs to before any sync frame is exchanged,
    // so the local copy is loaded first. Copies saved before epochs existed count as epoch 0.
    const loadLocalCopy = async () => {
      await persistence.whenSynced;
      if (disposed) return;
      setOfflineReady(true);
      if (epoch !== null) {
        rememberEpoch(epoch);
        return;
      }
      const stored: unknown = await persistence.get(EPOCH_KEY);
      if (typeof stored === 'number') {
        epoch = stored;
      } else if (ydoc.store.clients.size > 0) {
        epoch = 0;
      }
    };

    // Helper: send binary frame if WS is open
    const sendFrame = (frame: Uint8Array) => {
      if (ws && ws.readyState === WebSocket.OPEN) {
        try {
          for (const message of splitFrame(frame)) ws.send(message);
        } catch {
          // Ignore send failures on closing socket
        }
      }
    };

    // 2. Local Y.Doc update broadcast
    const handleDocUpdate = (update: Uint8Array, origin: unknown) => {
      if (disposed) return;
      if (origin === 'remote' || origin === 'restore') return;
      if (!canEdit(roleRef.current)) return;
      if (!ws || ws.readyState !== WebSocket.OPEN) return;

      const encoder = encoding.createEncoder();
      syncProtocol.writeUpdate(encoder, update);
      setUnconfirmed(unconfirmed + 1);
      sendFrame(wrapWireFrame(MSG_SYNC, encoding.toUint8Array(encoder)));
    };

    // 3. Awareness updates (local broadcast + React state refresh)
    const handleAwarenessUpdate = (
      { added, updated, removed }: { added: number[]; updated: number[]; removed: number[] },
      origin: unknown,
    ) => {
      if (disposed) return;

      setCollaborators(
        extractCollaborators(awareness, {
          ...userRef.current,
          role: roleRef.current,
        }),
      );

      if (origin === 'remote') return;
      const changedClients = added.concat(updated, removed);
      if (changedClients.length === 0) return;
      if (!ws || ws.readyState !== WebSocket.OPEN) return;

      const payload = awarenessProtocol.encodeAwarenessUpdate(awareness, changedClients);
      sendFrame(wrapWireFrame(MSG_AWARENESS, payload));
    };

    ydoc.on('update', handleDocUpdate);
    awareness.on('update', handleAwarenessUpdate);

    const clearReconnectTimer = () => {
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
    };

    const scheduleReconnect = () => {
      if (disposed) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setStatus('offline');
        setSynced(false);
        return;
      }
      clearReconnectTimer();
      setStatus('reconnecting');
      setSynced(false);

      const delay = Math.min(BASE_BACKOFF_MS * 2 ** reconnectAttempt, MAX_BACKOFF_MS);
      reconnectAttempt += 1;
      reconnectTimer = window.setTimeout(() => {
        reconnectTimer = null;
        connect();
      }, delay);
    };

    const handleSnapshotRestore = async (raw: RawSnapshotRestoredEvent) => {
      if (disposed) return;

      const normalizedEvent: RoomEvent = {
        type: 'snapshot_restored',
        snapshotId: raw.snapshotId ?? 'unknown',
        label: raw.label ?? 'Restored snapshot',
        restoredBy: raw.restoredBy ?? 'unknown',
        restoredByName: raw.restoredByName ?? 'Collaborator',
        timestamp: typeof raw.timestamp === 'number' ? raw.timestamp : Date.now(),
        whileAway: raw.whileAway === true,
      };

      let restoredBytes: Uint8Array | undefined;
      if (typeof raw.stateBase64 === 'string' && raw.stateBase64.length > 0) {
        try {
          restoredBytes = base64ToUint8Array(raw.stateBase64);
        } catch {
          restoredBytes = undefined;
        }
      }

      // Clear local IndexedDB so stale pre-restore updates never resurrect
      try {
        await persistence.clearData();
      } catch {
        // Proceed with in-memory replacement even if IndexedDB clear fails
      }

      if (disposed) return;

      setLastEvent(normalizedEvent);
      onRoomEventRef.current?.(normalizedEvent);

      // Replace Y.Doc & Awareness atomically so editors rebind cleanly
      generationRef.current += 1;
      const nextSession = createRoomSession(
        documentId,
        generationRef.current,
        restoredBytes,
        typeof raw.epoch === 'number' ? raw.epoch : null,
      );
      setSession(nextSession);
    };

    const handleRoomEventPayload = (payload: Uint8Array) => {
      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(textDecoder.decode(payload));
      } catch {
        return;
      }

      if (
        parsedJson &&
        typeof parsedJson === 'object' &&
        (parsedJson as { type?: unknown }).type === 'snapshot_restored'
      ) {
        void handleSnapshotRestore(parsedJson as RawSnapshotRestoredEvent);
        return;
      }

      const event = decodeRoomEventPayload(payload);
      if (!event) return;
      if (event.type === 'room_state') {
        rememberEpoch(event.epoch);
        return;
      }
      if (event.type === 'document_deleted') {
        // Permanently deleted for everyone, so the copy on this device goes too
        void persistence.clearData().catch(() => {});
      }
      if (
        event.type === 'role_changed' &&
        event.userId === userRef.current.id &&
        (!event.role || !canEdit(event.role))
      ) {
        setUnconfirmed(0); // read-only clients never get confirmations
      }
      setLastEvent(event);
      onRoomEventRef.current?.(event);
    };

    const connect = () => {
      if (disposed) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setStatus('offline');
        setSynced(false);
        return;
      }

      clearReconnectTimer();
      setStatus((prev) => (prev === 'reconnecting' ? 'reconnecting' : 'connecting'));

      const url = buildWsUrl(documentId, epoch, token, shareToken);
      let socket: WebSocket;
      try {
        socket = new WebSocket(url);
      } catch {
        scheduleReconnect();
        return;
      }

      socket.binaryType = 'arraybuffer';
      const joiner = new FrameJoiner();
      ws = socket;

      socket.onopen = () => {
        if (disposed || ws !== socket) {
          socket.close();
          return;
        }
        reconnectAttempt = 0;
        setUnconfirmed(0);
        setStatus('connected');

        // Send SyncStep1 so server replies with SyncStep2 (and merges offline edits)
        const syncEncoder = encoding.createEncoder();
        syncProtocol.writeSyncStep1(syncEncoder, ydoc);
        sendFrame(wrapWireFrame(MSG_SYNC, encoding.toUint8Array(syncEncoder)));

        // Ensure local awareness identity is always populated before announcing
        const existingState = awareness.getLocalState();
        const baseState =
          existingState && typeof existingState === 'object'
            ? (existingState as Record<string, unknown>)
            : {};
        awareness.setLocalState({
          ...baseState,
          user: {
            id: userRef.current.id,
            name: userRef.current.name,
            color: userRef.current.color,
            role: roleRef.current,
          },
        });

        // Send current local awareness state
        const awarenessPayload = awarenessProtocol.encodeAwarenessUpdate(awareness, [
          ydoc.clientID,
        ]);
        sendFrame(wrapWireFrame(MSG_AWARENESS, awarenessPayload));
      };

      socket.onmessage = (event) => {
        if (disposed || ws !== socket) return;
        if (!(event.data instanceof ArrayBuffer)) return;

        const data = joiner.add(new Uint8Array(event.data));
        const frame = data && unwrapWireFrame(data);
        if (!frame) return;

        if (frame.type === MSG_SYNC) {
          try {
            const decoder = decoding.createDecoder(frame.payload);
            const replyEncoder = encoding.createEncoder();
            const syncMsgType = syncProtocol.readSyncMessage(
              decoder,
              replyEncoder,
              ydoc,
              'remote',
            );

            // If we're read-only, only answer SyncStep1? Note: readSyncMessage writes
            // SyncStep2 in response to server SyncStep1; server enforces RBAC too.
            if (encoding.length(replyEncoder) > 0 && canEdit(roleRef.current)) {
              setUnconfirmed(unconfirmed + 1);
              sendFrame(wrapWireFrame(MSG_SYNC, encoding.toUint8Array(replyEncoder)));
            }

            if (syncMsgType === syncProtocol.messageYjsSyncStep2) {
              setSynced(true);
            }
          } catch {
            // Ignore malformed sync frames
          }
        } else if (frame.type === MSG_AWARENESS) {
          try {
            awarenessProtocol.applyAwarenessUpdate(awareness, frame.payload, 'remote');
          } catch {
            // Ignore malformed awareness frames
          }
        } else if (frame.type === MSG_ACK) {
          setUnconfirmed(unconfirmed - 1);
        } else if (frame.type === MSG_ROOM_EVENT) {
          handleRoomEventPayload(frame.payload);
        }
      };

      socket.onerror = () => {
        // Close event will trigger reconnect
      };

      socket.onclose = (event) => {
        if (ws === socket) {
          ws = null;
        }
        if (disposed || event.code === WS_CLOSE_DOCUMENT_DELETED) return;
        scheduleReconnect();
      };
    };

    const handleOnline = () => {
      if (disposed) return;
      reconnectAttempt = 0;
      if (!ws || ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
        connect();
      }
    };

    const handleOffline = () => {
      if (disposed) return;
      clearReconnectTimer();
      setStatus('offline');
      setSynced(false);
      if (ws) {
        try {
          ws.close(1000, 'offline');
        } catch {
          // Ignore close errors
        }
        ws = null;
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    void Promise.race([
      loadLocalCopy(),
      new Promise((resolve) => window.setTimeout(resolve, LOCAL_COPY_TIMEOUT_MS)),
    ])
      .catch(() => {
        // Keep working online without a local copy
      })
      .then(() => {
        if (!disposed && !ws) connect();
      });

    return () => {
      disposed = true;
      clearReconnectTimer();
      if (savingTimer !== null) window.clearTimeout(savingTimer);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      ydoc.off('update', handleDocUpdate);
      awareness.off('update', handleAwarenessUpdate);

      // Close socket (DO cleanupSocketAwareness broadcasts removal to peers on close).
      // Do NOT wipe local awareness state to null here — that breaks React StrictMode remount.
      if (ws) {
        const socketToClose = ws;
        ws = null;
        try {
          socketToClose.close(1000, 'unmount');
        } catch {
          // Ignore close errors
        }
      }

      persistence.destroy().catch(() => {
        // Ignore destroy errors
      });
      if (persistenceRef.current === persistence) {
        persistenceRef.current = null;
      }
    };
  }, [activeSession, documentId, token, shareToken, ydoc, awareness]);

  // Destroy superseded sessions cleanly on the next tick (StrictMode-safe:
  // never destroys the currently active Y.Doc during effect double-invocation)
  const prevSessionRef = useRef<RoomSession>(activeSession);
  useEffect(() => {
    const prev = prevSessionRef.current;
    if (prev !== activeSession) {
      prevSessionRef.current = activeSession;
      const timer = window.setTimeout(() => {
        try {
          prev.awareness.destroy();
          prev.ydoc.destroy();
        } catch {
          // Already destroyed
        }
      }, 0);
      return () => window.clearTimeout(timer);
    }
  }, [activeSession]);

  const statusRef = useRef<ConnectionStatus>(status);
  const syncedRef = useRef<boolean>(synced);
  statusRef.current = status;
  syncedRef.current = synced;

  // Keep provider identity stable across status/synced changes so TipTap's
  // useEditor(..., [ydoc, provider]) is not torn down & recreated when going
  // offline or reconnecting (which would lose focus and break offline typing).
  const provider = useMemo<YjsRoomProvider>(
    () => ({
      awareness,
      doc: ydoc,
      documentId,
      get status() {
        return statusRef.current;
      },
      get synced() {
        return syncedRef.current;
      },
    }),
    [awareness, ydoc, documentId],
  );

  return {
    ydoc,
    provider,
    awareness,
    status,
    synced,
    saving,
    offlineReady,
    collaborators,
    lastEvent,
  };
}
