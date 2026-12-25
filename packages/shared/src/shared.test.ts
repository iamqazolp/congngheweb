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
