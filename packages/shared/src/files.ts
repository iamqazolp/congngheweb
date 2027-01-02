/** File types that can be attached to a document. Archives, programs, HTML and SVG are left out. */
export const ALLOWED_FILE_EXTENSIONS = [
  'pdf',
  'doc',
  'docx',
  'xls',
  'xlsx',
  'ppt',
  'pptx',
  'txt',
  'md',
  'markdown',
  'csv',
  'png',
  'jpg',
  'jpeg',
  'gif',
  'webp',
] as const;

export const ALLOWED_FILES_LABEL = 'PDF, Word, Excel, PowerPoint, text, CSV and images';

/** How many bytes at the start and end of a file `matchesFileType` needs. */
export const FILE_CHECK_BYTES = 1024 * 1024;

export function fileExtension(name: string): string {
  return /\.([^.]+)$/.exec(name.trim())?.[1]?.toLowerCase() ?? '';
}

export function isAllowedFileName(name: string): boolean {
  return (ALLOWED_FILE_EXTENSIONS as readonly string[]).includes(fileExtension(name));
}

function ascii(bytes: Uint8Array): string {
  return new TextDecoder('latin1').decode(bytes);
}

/**
 * Check that the content fits the extension, so a renamed archive or program is refused.
 * `head` and `tail` are the first and last bytes of the file and may overlap.
 */
export function matchesFileType(extension: string, head: Uint8Array, tail: Uint8Array): boolean {
  const startsWith = (...bytes: number[]) => bytes.every((byte, i) => head[i] === byte);
  const isOldOffice = startsWith(0xd0, 0xcf, 0x11, 0xe0);

  switch (extension) {
    case 'pdf':
      return ascii(head.subarray(0, 1024)).includes('%PDF-');
    case 'png':
      return startsWith(0x89, 0x50, 0x4e, 0x47);
    case 'jpg':
    case 'jpeg':
      return startsWith(0xff, 0xd8, 0xff);
    case 'gif':
      return ascii(head.subarray(0, 4)) === 'GIF8';
    case 'webp':
      return ascii(head.subarray(0, 4)) === 'RIFF' && ascii(head.subarray(8, 12)) === 'WEBP';
    case 'doc':
    case 'xls':
    case 'ppt':
      return isOldOffice;
    case 'docx':
    case 'xlsx':
    case 'pptx':
      // These are ZIP archives. The list of entries at the end names a part that only Office
      // files have. Password-protected ones use the old container instead.
      return isOldOffice || (startsWith(0x50, 0x4b) && ascii(tail).includes('[Content_Types].xml'));
    case 'txt':
    case 'md':
    case 'markdown':
    case 'csv':
      // Binary files contain zero bytes. Text only does in UTF-16, which starts with a marker.
      return startsWith(0xff, 0xfe) || startsWith(0xfe, 0xff) || !head.includes(0);
    default:
      return false;
  }
}
