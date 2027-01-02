import {
  ALLOWED_FILE_EXTENSIONS,
  ALLOWED_FILES_LABEL,
  FILE_CHECK_BYTES,
  fileExtension,
  isAllowedFileName,
  matchesFileType,
  MAX_FILE_BYTES,
} from '@collabstudio/shared';
import { formatBytes } from './utils';

/** Value for the `accept` attribute of file inputs. */
export const FILE_ACCEPT = ALLOWED_FILE_EXTENSIONS.map((ext) => `.${ext}`).join(',');

/** Why a file cannot be uploaded, or null when it can. The server applies the same rules. */
export async function findFileProblem(file: File): Promise<string | null> {
  if (!isAllowedFileName(file.name)) {
    return `This file type is not supported. Allowed: ${ALLOWED_FILES_LABEL}.`;
  }
  if (file.size > MAX_FILE_BYTES) {
    return `The file is too large. Files must be ${formatBytes(MAX_FILE_BYTES)} or smaller.`;
  }
  if (file.size === 0) return 'The file is empty.';
  const read = async (part: Blob) => new Uint8Array(await part.arrayBuffer());
  const [head, tail] = await Promise.all([
    read(file.slice(0, FILE_CHECK_BYTES)),
    read(file.slice(-FILE_CHECK_BYTES)),
  ]);
  return matchesFileType(fileExtension(file.name), head, tail)
    ? null
    : 'The content does not match the file extension.';
}
