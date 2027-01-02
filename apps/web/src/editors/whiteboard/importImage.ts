import type { WbElement } from '@collabstudio/shared';
import * as Y from 'yjs';
import { encodeImages } from '@/lib/image-encode';

const MAX_WIDTH = 960;
const MAX_HEIGHT = 600;
const IMAGE_BUDGET = 1_300_000;

/** Convert a picture to the Yjs state of a whiteboard that shows it. */
export async function imageToYjsState(file: File): Promise<Uint8Array> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_WIDTH / bitmap.width, MAX_HEIGHT / bitmap.height);
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  bitmap.close();
  const bytes = new Uint8Array(await file.arrayBuffer());
  const [src] = await encodeImages([{ bytes, mime: file.type, width, height, uses: 1 }], IMAGE_BUDGET);
  if (!src) throw new Error('Could not read the picture');

  const id = `image-${crypto.randomUUID().slice(0, 8)}`;
  const ydoc = new Y.Doc();
  ydoc.transact(() => {
    const meta = ydoc.getMap<unknown>('meta');
    meta.set('background', '#FFFFFF');
    meta.set('gridEnabled', true);
    meta.set('version', 1);
    ydoc.getMap<WbElement>('elements').set(id, {
      id,
      type: 'image',
      x: 120,
      y: 80,
      width,
      height,
      stroke: '#CBD5E1',
      fill: '#FFFFFF',
      strokeWidth: 1,
      opacity: 1,
      src,
      text: file.name,
      updatedAt: Date.now(),
    });
    ydoc.getArray<string>('order').push([id]);
  });
  return Y.encodeStateAsUpdate(ydoc);
}
