import { fileExtension, MAX_INITIAL_STATE_CHARS, type DocumentRecord, type DocumentType } from '@collabstudio/shared';
import { api } from './api';
import { findFileProblem } from './file-check';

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

type Content = { initialMarkdown: string } | { initialState: string };

const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'gif', 'webp'];

/** PowerPoint files open as slides, pictures on a whiteboard, everything else as text. */
function targetType(extension: string): DocumentType {
  if (extension === 'ppt' || extension === 'pptx') return 'pptx';
  return IMAGE_EXTENSIONS.includes(extension) ? 'whiteboard' : 'doc';
}

/** Editable content of a file, or null when its format cannot be converted. */
async function convert(file: File, extension: string): Promise<Content | null> {
  if (['md', 'markdown', 'txt'].includes(extension)) {
    const text = await file.text();
    return text.length <= MAX_MARKDOWN_CHARS ? { initialMarkdown: text } : null;
  }
  try {
    let state: Uint8Array;
    if (extension === 'docx') {
      state = await (await import('@/editors/doc/importDocx')).docxToYjsState(file);
    } else if (extension === 'pptx') {
      state = await (await import('@/editors/pptx/importPptx')).pptxToYjsState(file);
    } else if (IMAGE_EXTENSIONS.includes(extension)) {
      state = await (await import('@/editors/whiteboard/importImage')).imageToYjsState(file);
    } else {
      return null;
    }
    const initialState = bytesToBase64(state);
    return initialState.length <= MAX_INITIAL_STATE_CHARS ? { initialState } : null;
  } catch (err) {
    console.warn('[import] could not convert the file', err); // for example password-protected
    return null;
  }
}

/** What a new document shows when its file is only attached. */
async function attachmentNotice(type: DocumentType, name: string): Promise<Content> {
  const hint = 'Open Files (the paperclip button at the top) to download this file.';
  if (type === 'pptx') {
    const { noticeDeck } = await import('@/editors/pptx/importPptx');
    return { initialState: bytesToBase64(noticeDeck(name, hint)) };
  }
  return { initialMarkdown: `# ${name}\n\n${hint}` };
}

/**
 * Create a document from a file: slides for PowerPoint, a whiteboard for pictures, text for
 * Markdown, plain text and Word. Formats that cannot be converted are only attached.
 * Converted files are attached as well, because the conversion simplifies the layout.
 */
export async function importFile(file: File, options: ImportOptions): Promise<ImportResult> {
  const problem = await findFileProblem(file);
  if (problem) throw new Error(problem);

  const extension = fileExtension(file.name);
  const content = await convert(file, extension);
  if (!content && !options.canStoreFiles) {
    throw new Error('Create an account to import this file. Guests cannot store files.');
  }

  const type = targetType(extension);
  const title = (content ? file.name.replace(/\.[^.]+$/, '') : file.name).trim().slice(0, 120);
  const { document } = await api.createDocument({
    title: title || 'Imported Document',
    type,
    folderId: options.folderId,
    orgId: options.orgId,
    ...(content ?? (await attachmentNotice(type, file.name))),
  });

  if (options.canStoreFiles && !(content && 'initialMarkdown' in content)) {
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
