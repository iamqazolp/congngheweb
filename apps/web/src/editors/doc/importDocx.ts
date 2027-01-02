import { generateJSON, getSchema } from '@tiptap/react';
import { prosemirrorJSONToYXmlFragment } from 'y-prosemirror';
import * as Y from 'yjs';
import { contentExtensions } from './schema';

/**
 * Convert a Word file to the Yjs state of a text document.
 * Keeps headings, bold/italic/underline, lists, links and tables. Pictures are left out: embedded
 * in the document they would exceed what a sync room can store.
 */
export async function docxToYjsState(file: File): Promise<Uint8Array> {
  const { default: mammoth } = await import('mammoth');
  const { value: html } = await mammoth.convertToHtml(
    { arrayBuffer: await file.arrayBuffer() },
    {
      styleMap: ["p[style-name='Title'] => h1:fresh", 'u => u'],
      convertImage: mammoth.images.imgElement(() => Promise.resolve({ src: '' })),
    },
  );
  const clean = html.replace(/<img\b[^>]*>/g, '');
  const ydoc = new Y.Doc();
  prosemirrorJSONToYXmlFragment(
    getSchema(contentExtensions),
    generateJSON(clean, contentExtensions),
    ydoc.getXmlFragment('default'),
  );
  return Y.encodeStateAsUpdate(ydoc);
}
