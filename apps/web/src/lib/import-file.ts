import { MAX_FILE_BYTES, MAX_INITIAL_STATE_CHARS, type DocumentRecord } from '@collabstudio/shared';
import { api } from './api';
import { formatBytes } from './utils';

const MAX_MARKDOWN_CHARS = 500_000;

export interface ImportOptions {
  folderId: string | null;
  orgId: string | null;
  /** Guests cannot store files, so they can only import formats that become editable text. */
  canStoreFiles: boolean;
  onProgress: (percent: number) => void;
}

export interface ImportResult {
  document: DocumentRecord;
  /** True when the content could not be converted and the file is only attached. */
  attachedOnly: boolean;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

async function convert(
  file: File,
  extension: string,
): Promise<{ initialMarkdown: string } | { initialState: string } | null> {
  if (['md', 'markdown', 'txt'].includes(extension)) {
    const text = await file.text();
    return text.length <= MAX_MARKDOWN_CHARS ? { initialMarkdown: text } : null;
  }
  if (extension === 'docx') {
    try {
      const { docxToYjsState } = await import('@/editors/doc/importDocx');
      const initialState = bytesToBase64(await docxToYjsState(file));
      return initialState.length <= MAX_INITIAL_STATE_CHARS ? { initialState } : null;
    } catch {
      return null; // for example a password-protected file
    }
  }
  return null;
}

/**
 * Create a document from any file. Markdown, text and Word files become editable text.
 * Every other format is stored unchanged in the Files panel of a new document.
 * Word files are converted and also attached, because the conversion drops pictures and layout.
 */
export async function importFile(file: File, options: ImportOptions): Promise<ImportResult> {
  if (file.size > MAX_FILE_BYTES) {
    throw new Error(`Files must be ${formatBytes(MAX_FILE_BYTES)} or smaller.`);
  }
  if (file.size === 0) throw new Error('The file is empty.');

  const extension = /\.([^.]+)$/.exec(file.name)?.[1]?.toLowerCase() ?? '';
  const content = await convert(file, extension);
  if (!content && !options.canStoreFiles) {
    throw new Error('Guests can import .md, .txt and .docx. Create an account for other files.');
  }

  const title = (content ? file.name.replace(/\.[^.]+$/, '') : file.name).trim().slice(0, 120);
  const { document } = await api.createDocument({
    title: title || 'Imported Document',
    type: 'doc',
    folderId: options.folderId,
    orgId: options.orgId,
    ...(content ?? {
      initialMarkdown: `# ${file.name}\n\nOpen Files (the paperclip button at the top) to download this file.`,
    }),
  });

  if (options.canStoreFiles && (!content || extension === 'docx')) {
    try {
      await api.uploadFile(document.id, file, null, options.onProgress);
    } catch (err) {
      // Do not leave a document behind that lacks the file it was created for
      await api.deleteDocument(document.id, true).catch(() => {});
      throw err;
    }
  }
  return { document, attachedOnly: !content };
}
