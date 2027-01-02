import { DurableObject } from 'cloudflare:workers';
import { MAX_FILE_BYTES } from '@collabstudio/shared';
import type { Env } from './env';
import { toUint8Array } from './lib/crypto';

/** SQLite rows in a Durable Object are limited to 2 MB, so files are stored in 1 MB pieces. */
const CHUNK_BYTES = 1024 * 1024;

/**
 * Bytes of one uploaded file (one object per file, addressed by file id).
 * Access control and metadata are handled by the Worker before it calls this object.
 * Uploads and downloads are streamed, so at most about one chunk is held in memory.
 */
export class FileStore extends DurableObject<Env> {
  async fetch(request: Request): Promise<Response> {
    if (request.method === 'PUT') return this.write(request);
    if (request.method === 'GET') return this.read();
    if (request.method === 'DELETE') {
      await this.ctx.storage.deleteAll();
      return Response.json({ ok: true });
    }
    return Response.json({ error: 'Method not allowed' }, { status: 405 });
  }

  private async write(request: Request): Promise<Response> {
    if (!request.body) return Response.json({ size: 0 });
    this.ctx.storage.sql.exec(
      'CREATE TABLE IF NOT EXISTS chunks (seq INTEGER PRIMARY KEY, data BLOB NOT NULL)',
    );

    const buffer = new Uint8Array(CHUNK_BYTES);
    let used = 0;
    let seq = 0;
    let size = 0;
    const flush = () => {
      if (used === 0) return;
      this.ctx.storage.sql.exec(
        'INSERT INTO chunks (seq, data) VALUES (?, ?)',
        seq,
        buffer.slice(0, used),
      );
      seq += 1;
      used = 0;
    };

    const reader = request.body.getReader() as ReadableStreamDefaultReader<Uint8Array>;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        // Count real bytes: the Content-Length header is only a hint from the client
        if (size > MAX_FILE_BYTES) {
          await reader.cancel();
          await this.ctx.storage.deleteAll();
          return Response.json({ error: 'File too large' }, { status: 413 });
        }
        for (let offset = 0; offset < value.byteLength; ) {
          const part = value.subarray(offset, offset + CHUNK_BYTES - used);
          buffer.set(part, used);
          used += part.byteLength;
          offset += part.byteLength;
          if (used === CHUNK_BYTES) flush();
        }
      }
      flush();
    } catch (err) {
      // The client went away halfway: do not keep a partial file
      await this.ctx.storage.deleteAll();
      console.error('[file-store:write:error]', err);
      return Response.json({ error: 'Upload interrupted' }, { status: 400 });
    }
    return Response.json({ size });
  }

  private read(): Response {
    const { sql } = this.ctx.storage;
    const exists =
      sql.exec("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'chunks'").toArray()
        .length > 0;
    if (!exists) return Response.json({ error: 'File not found' }, { status: 404 });

    let seq = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        const row = sql
          .exec<{ data: ArrayBuffer }>('SELECT data FROM chunks WHERE seq = ?', seq)
          .toArray()[0];
        if (!row) {
          controller.close();
          return;
        }
        seq += 1;
        controller.enqueue(toUint8Array(row.data));
      },
    });
    return new Response(body);
  }
}
