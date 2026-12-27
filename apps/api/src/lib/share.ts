import type { Context } from 'hono';
import { getCookie } from 'hono/cookie';
import type { AppContextEnv } from '../env';
import { sha256Hex } from './crypto';

export interface ShareCredentials {
  shareToken: string | null;
  shareUnlockProof: string | null;
}

export function shareUnlockCookieName(docId: string): string {
  return `collab_share_unlock_${docId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
}

export async function computeShareUnlockProof(docId: string, passwordHash: string): Promise<string> {
  return sha256Hex(`${docId}:${passwordHash}`);
}

/** Share token from the query string plus the unlock cookie set by POST /api/share/:token/unlock. */
export function readShareCredentials(
  c: Context<AppContextEnv>,
  documentId: string,
): ShareCredentials {
  return {
    shareToken: c.req.query('shareToken') ?? null,
    shareUnlockProof: getCookie(c, shareUnlockCookieName(documentId)) ?? null,
  };
}
