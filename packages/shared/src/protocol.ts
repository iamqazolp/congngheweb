import { z } from 'zod';
import { ChatMessageSchema, RoleSchema } from './types';

/**
 * Custom binary framing over CollabRoom WebSocket:
 *   byte[0]    = message type (MSG_SYNC | MSG_AWARENESS | MSG_ROOM_EVENT | MSG_ACK)
 *   byte[1..]  = payload bytes (Yjs sync frame, Yjs awareness frame, or UTF-8 JSON RoomEvent)
 *                MSG_ACK has no payload: the room stored one sync update from this client.
 */
export const MSG_SYNC = 0;
export const MSG_AWARENESS = 1;
export const MSG_ROOM_EVENT = 2;
export const MSG_ACK = 3;

/** WebSocket close code sent when the document was permanently deleted. */
export const WS_CLOSE_DOCUMENT_DELETED = 4004;

export type WireMessageType =
  | typeof MSG_SYNC
  | typeof MSG_AWARENESS
  | typeof MSG_ROOM_EVENT
  | typeof MSG_ACK;

export const ChatMessageEventSchema = z.object({
  type: z.literal('chat_message'),
  message: ChatMessageSchema,
});

export const SnapshotRestoredEventSchema = z.object({
  type: z.literal('snapshot_restored'),
  snapshotId: z.string(),
  label: z.string(),
  restoredBy: z.string(),
  restoredByName: z.string(),
  timestamp: z.number(),
  /** Number of restores this room has gone through, including this one. */
  epoch: z.number().optional(),
  /** True when the restore happened while this client was not connected. */
  whileAway: z.boolean().optional(),
});

/** First frame after connecting: tells the client which restore epoch its local copy belongs to. */
export const RoomStateEventSchema = z.object({
  type: z.literal('room_state'),
  epoch: z.number(),
});

export const DocumentDeletedEventSchema = z.object({
  type: z.literal('document_deleted'),
  timestamp: z.number(),
});

export const RoleChangedEventSchema = z.object({
  type: z.literal('role_changed'),
  userId: z.string(),
  role: RoleSchema.nullable(),
  timestamp: z.number(),
});

export const DocumentRenamedEventSchema = z.object({
  type: z.literal('document_renamed'),
  title: z.string(),
  updatedBy: z.string(),
  timestamp: z.number(),
});

export const CommentUpdatedEventSchema = z.object({
  type: z.literal('comment_updated'),
  documentId: z.string(),
  commentId: z.string(),
  action: z.enum(['created', 'resolved', 'reopened', 'deleted']),
  timestamp: z.number(),
});

/** A file was attached to or removed from the document. */
export const FilesUpdatedEventSchema = z.object({
  type: z.literal('files_updated'),
  timestamp: z.number(),
});

export const RoomEventSchema = z.discriminatedUnion('type', [
  ChatMessageEventSchema,
  SnapshotRestoredEventSchema,
  RoleChangedEventSchema,
  DocumentRenamedEventSchema,
  CommentUpdatedEventSchema,
  RoomStateEventSchema,
  DocumentDeletedEventSchema,
  FilesUpdatedEventSchema,
]);

export type RoomEvent = z.infer<typeof RoomEventSchema>;

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export function encodeRoomEventFrame(event: RoomEvent): Uint8Array {
  const payload = textEncoder.encode(JSON.stringify(event));
  const frame = new Uint8Array(1 + payload.byteLength);
  frame[0] = MSG_ROOM_EVENT;
  frame.set(payload, 1);
  return frame;
}

export function decodeRoomEventPayload(payload: Uint8Array): RoomEvent | null {
  try {
    const parsed = JSON.parse(textDecoder.decode(payload));
    const result = RoomEventSchema.safeParse(parsed);
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

export function wrapWireFrame(type: WireMessageType, payload: Uint8Array): Uint8Array {
  const frame = new Uint8Array(1 + payload.byteLength);
  frame[0] = type;
  frame.set(payload, 1);
  return frame;
}

export function unwrapWireFrame(data: Uint8Array): { type: number; payload: Uint8Array } | null {
  if (data.byteLength < 1) return null;
  return {
    type: data[0],
    payload: data.subarray(1),
  };
}
