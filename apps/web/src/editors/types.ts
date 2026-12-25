import type { MutableRefObject } from 'react';
import type * as Y from 'yjs';
import type { Role } from '@collabstudio/shared';
import type { YjsRoomProvider } from '@/lib/yjs-client';

export interface EditorExportHandle {
  exportPptx?: () => Promise<void>;
  exportPng?: () => Promise<void>;
  exportSvg?: () => Promise<void>;
  exportDocx?: () => Promise<void>;
  exportMarkdown?: () => string;
  exportHtml?: () => string;
  getSelectedText?: () => string;
  presentFullscreen?: () => void;
}

export interface BaseEditorProps {
  ydoc: Y.Doc;
  provider: YjsRoomProvider;
  role: Role;
  documentTitle: string;
  onExportRef?: MutableRefObject<EditorExportHandle | null>;
}
