import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import {
  canComment,
  canDeleteDocument,
  canEdit,
  canManagePermissions,
  canView,
  decodeRoomEventPayload,
  encodeRoomEventFrame,
  isOwner,
  MSG_ROOM_EVENT,
  roleRank,
  FrameJoiner,
  isAllowedFileName,
  matchesFileType,
  MAX_MESSAGE_BYTES,
  MSG_SYNC,
  splitFrame,
  seedDocFromMarkdown,
  seedYDocFromTemplate,
  unwrapWireFrame,
} from './index';

describe('RBAC helpers', () => {
  it('enforces role hierarchy accurately', () => {
    expect(roleRank('viewer')).toBeLessThan(roleRank('commenter'));
    expect(roleRank('commenter')).toBeLessThan(roleRank('editor'));
    expect(roleRank('editor')).toBeLessThan(roleRank('owner'));

    expect(canView('viewer')).toBe(true);
    expect(canComment('viewer')).toBe(false);
    expect(canComment('commenter')).toBe(true);
    expect(canEdit('commenter')).toBe(false);
    expect(canEdit('editor')).toBe(true);
    expect(canManagePermissions('editor')).toBe(true);
    expect(canDeleteDocument('editor')).toBe(false);
    expect(canDeleteDocument('owner')).toBe(true);
    expect(isOwner('owner')).toBe(true);
  });
});

describe('protocol framing', () => {
  it('round-trips a RoomEvent frame', () => {
    const frame = encodeRoomEventFrame({
      type: 'document_renamed',
      title: 'Q4 Roadmap',
      updatedBy: 'u1',
      timestamp: 1700000000000,
    });
    const unwrapped = unwrapWireFrame(frame);
    expect(unwrapped?.type).toBe(MSG_ROOM_EVENT);
    const decoded = unwrapped ? decodeRoomEventPayload(unwrapped.payload) : null;
    expect(decoded).toEqual({
      type: 'document_renamed',
      title: 'Q4 Roadmap',
      updatedBy: 'u1',
      timestamp: 1700000000000,
    });
  });
});

describe('seedYDocFromTemplate', () => {
  it('seeds doc, pptx, and whiteboard Y.Docs idempotently', () => {
    const docY = new Y.Doc();
    seedYDocFromTemplate(docY, 'doc', 'meeting-notes');
    const frag = docY.getXmlFragment('default');
    expect(frag.length).toBeGreaterThan(0);
    const before = frag.length;
    seedYDocFromTemplate(docY, 'doc', 'meeting-notes');
    expect(frag.length).toBe(before);

    const pptxY = new Y.Doc();
    seedYDocFromTemplate(pptxY, 'pptx', 'pitch-deck');
    expect(pptxY.getArray('slides').length).toBe(4);
    expect(pptxY.getMap('meta').get('aspectRatio')).toBe('16:9');

    const wbY = new Y.Doc();
    seedYDocFromTemplate(wbY, 'whiteboard', 'architecture-flow');
    expect(wbY.getMap('elements').size).toBeGreaterThan(0);
    expect(wbY.getArray('order').length).toBe(wbY.getMap('elements').size);
  });

  it('seeds a document from Markdown headings, lists, quotes, and code blocks', () => {
    const docY = new Y.Doc();
    seedDocFromMarkdown(
      docY,
      '# Project Spec\n\nIntro paragraph.\n\n- Item A\n- Item B\n\n> Quoted line\n\n```\nconst x = 1;\n```',
    );
    const frag = docY.getXmlFragment('default');
    expect(frag.length).toBeGreaterThanOrEqual(4);
    expect(frag.toString()).toContain('Project Spec');
    expect(frag.toString()).toContain('Item A');
    expect(frag.toString()).toContain('const x = 1;');
  });
});

describe('large frames', () => {
  it('splits a frame into messages and joins them again', () => {
    const frame = new Uint8Array(MAX_MESSAGE_BYTES * 2 + 5).map((_, i) => i % 251);
    frame[0] = MSG_SYNC;
    const messages = splitFrame(frame);
    expect(messages).toHaveLength(3);
    expect(messages.every((m) => m.byteLength <= MAX_MESSAGE_BYTES)).toBe(true);
    const joiner = new FrameJoiner();
    expect(messages.slice(0, 2).map((m) => joiner.add(m))).toEqual([null, null]);
    expect(Buffer.from(joiner.add(messages[2])!).equals(Buffer.from(frame))).toBe(true);
    const small = new Uint8Array([MSG_SYNC, 1]);
    expect(splitFrame(small)).toEqual([small]);
    expect(joiner.add(small)).toBe(small);
  });
});

describe('allowed files', () => {
  const bytes = (text: string) => Uint8Array.from(text, (ch) => ch.charCodeAt(0));
  const fits = (ext: string, text: string) => matchesFileType(ext, bytes(text), bytes(text));

  it('accepts only the listed extensions', () => {
    expect(isAllowedFileName('Báo cáo.PDF')).toBe(true);
    for (const name of ['a.zip', 'a.rar', 'a.exe', 'a.html', 'a.svg', 'a.docm', 'a.pdf.exe', 'pdf']) {
      expect(isAllowedFileName(name), name).toBe(false);
    }
  });

  it('refuses content that does not fit the extension', () => {
    expect(fits('docx', 'PK\x03\x04 word/document.xml [Content_Types].xml')).toBe(true);
    expect(fits('docx', 'PK\x03\x04 photo.jpg')).toBe(false);
    expect(fits('pdf', '%PDF-1.7')).toBe(true);
    expect(fits('pdf', 'MZ\0')).toBe(false);
    expect(fits('txt', 'plain')).toBe(true);
    expect(fits('txt', 'PK\x03\x04\x14\0')).toBe(false);
    expect(fits('csv', '\xff\xfea\0')).toBe(true);
  });
});
