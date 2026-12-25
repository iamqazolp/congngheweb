import * as Y from 'yjs';
import type { DocumentType } from './types';
import {
  SLIDE_THEMES,
  type DeckMeta,
  type SlideData,
  type WbElement,
} from './models';

export interface DocumentTemplate {
  id: string;
  type: DocumentType;
  name: string;
  description: string;
  badge: string;
}

export interface DocBlockSeed {
  node: 'heading' | 'paragraph' | 'bulletList' | 'orderedList' | 'blockquote' | 'codeBlock';
  attrs?: Record<string, string | number>;
  text?: string;
  items?: string[];
}

export const DOCUMENT_TEMPLATES: DocumentTemplate[] = [
  // Docs
  {
    id: 'blank',
    type: 'doc',
    name: 'Blank Document',
    description: 'Start from a clean canvas with a title heading.',
    badge: 'Empty',
  },
  {
    id: 'meeting-notes',
    type: 'doc',
    name: 'Meeting Notes',
    description: 'Structured agenda, decisions, and owner-assigned action items.',
    badge: 'Team',
  },
  {
    id: 'product-spec',
    type: 'doc',
    name: 'Product Spec',
    description: 'Problem statement, goals, non-goals, and rollout plan.',
    badge: 'Product',
  },
  // PPTX
  {
    id: 'blank',
    type: 'pptx',
    name: 'Blank Deck',
    description: 'Single clean title slide ready for your content.',
    badge: 'Empty',
  },
  {
    id: 'pitch-deck',
    type: 'pptx',
    name: 'Product Overview Deck',
    description: 'Five-slide narrative covering context, architecture, metrics, and roadmap.',
    badge: 'Deck',
  },
  {
    id: 'sprint-review',
    type: 'pptx',
    name: 'Sprint Review',
    description: 'Three concise slides for shipped highlights, blockers, and next sprint.',
    badge: 'Team',
  },
  // Whiteboard
  {
    id: 'blank',
    type: 'whiteboard',
    name: 'Blank Canvas',
    description: 'Infinite dot-grid whiteboard with zero starter objects.',
    badge: 'Empty',
  },
  {
    id: 'architecture-flow',
    type: 'whiteboard',
    name: 'System Flow Diagram',
    description: 'Connected client, edge API, Durable Object, and database nodes.',
    badge: 'Diagram',
  },
  {
    id: 'retro-board',
    type: 'whiteboard',
    name: 'Team Retrospective',
    description: 'Three labeled columns with starter sticky notes for group input.',
    badge: 'Workshop',
  },
];

export function getTemplatesForType(type: DocumentType): DocumentTemplate[] {
  return DOCUMENT_TEMPLATES.filter((t) => t.type === type);
}

// ---------------------------------------------------------------------------
// Doc starter seeds
// ---------------------------------------------------------------------------

const DOC_SEEDS: Record<string, DocBlockSeed[]> = {
  blank: [
    { node: 'heading', attrs: { level: 1 }, text: 'Untitled Document' },
    { node: 'paragraph', text: '' },
  ],
  'meeting-notes': [
    { node: 'heading', attrs: { level: 1 }, text: 'Weekly Sync — Meeting Notes' },
    { node: 'paragraph', text: 'Date: Add date   |   Facilitator: Add name   |   Attendees: Add team' },
    { node: 'heading', attrs: { level: 2 }, text: 'Agenda' },
    {
      node: 'bulletList',
      items: [
        'Review previous action items and blockers',
        'Share status updates across engineering and design',
        'Align on priorities for the next milestone',
      ],
    },
    { node: 'heading', attrs: { level: 2 }, text: 'Key Decisions' },
    {
      node: 'blockquote',
      text: 'Record agreed decisions and any trade-offs here so everyone stays aligned.',
    },
    { node: 'heading', attrs: { level: 2 }, text: 'Action Items' },
    {
      node: 'orderedList',
      items: [
        'Owner — Summarize scope changes before Thursday',
        'Owner — Publish updated prototype link in room chat',
        'Owner — Save a version snapshot once approved',
      ],
    },
  ],
  'product-spec': [
    { node: 'heading', attrs: { level: 1 }, text: 'Feature Specification' },
    { node: 'paragraph', text: 'Status: Draft   |   Owner: Unassigned   |   Target Release: TBD' },
    { node: 'heading', attrs: { level: 2 }, text: '1. Problem Statement' },
    {
      node: 'paragraph',
      text: 'Describe the core user problem, who experiences it, and why solving it matters now.',
    },
    { node: 'heading', attrs: { level: 2 }, text: '2. Goals' },
    {
      node: 'bulletList',
      items: [
        'Deliver a fast, local-first editing workflow with zero data loss',
        'Keep collaboration permissions explicit and easy to audit',
        'Measure adoption and latency after rollout',
      ],
    },
    { node: 'heading', attrs: { level: 2 }, text: '3. Out of Scope' },
    {
      node: 'bulletList',
      items: ['Legacy import formats beyond the initial release', 'Automated external webhooks'],
    },
    { node: 'heading', attrs: { level: 2 }, text: '4. Milestones' },
    {
      node: 'orderedList',
      items: ['Design sign-off', 'Implementation & QA verification', 'Production rollout'],
    },
  ],
};

function populateDocFragment(ydoc: Y.Doc, templateId: string): void {
  const fragment = ydoc.getXmlFragment('default');
  if (fragment.length > 0) return;

  const blocks = DOC_SEEDS[templateId] ?? DOC_SEEDS.blank;
  const elements: Y.XmlElement[] = [];

  for (const block of blocks) {
    if (block.node === 'heading') {
      const el = new Y.XmlElement('heading');
      el.setAttribute('level', String(block.attrs?.level ?? 1));
      if (block.text) {
        el.insert(0, [new Y.XmlText(block.text)]);
      }
      elements.push(el);
    } else if (block.node === 'paragraph') {
      const el = new Y.XmlElement('paragraph');
      if (block.text) {
        el.insert(0, [new Y.XmlText(block.text)]);
      }
      elements.push(el);
    } else if (block.node === 'blockquote') {
      const quote = new Y.XmlElement('blockquote');
      const p = new Y.XmlElement('paragraph');
      if (block.text) {
        p.insert(0, [new Y.XmlText(block.text)]);
      }
      quote.insert(0, [p]);
      elements.push(quote);
    } else if (block.node === 'codeBlock') {
      const code = new Y.XmlElement('codeBlock');
      if (block.text) {
        code.insert(0, [new Y.XmlText(block.text)]);
      }
      elements.push(code);
    } else if (block.node === 'bulletList' || block.node === 'orderedList') {
      const list = new Y.XmlElement(block.node);
      const listItems = (block.items ?? []).map((itemText) => {
        const li = new Y.XmlElement('listItem');
        const p = new Y.XmlElement('paragraph');
        p.insert(0, [new Y.XmlText(itemText)]);
        li.insert(0, [p]);
        return li;
      });
      if (listItems.length > 0) {
        list.insert(0, listItems);
      }
      elements.push(list);
    }
  }

  if (elements.length > 0) {
    fragment.insert(0, elements);
  }
}

// ---------------------------------------------------------------------------
// PPTX starter seeds
// ---------------------------------------------------------------------------

function buildPptxSeeds(templateId: string): { meta: DeckMeta; slides: SlideData[] } {
  if (templateId === 'pitch-deck') {
    return {
      meta: { themeId: 'studio', aspectRatio: '16:9', version: 1 },
      slides: [
        {
          id: 'slide-1',
          layout: 'title',
          title: 'Product Overview',
          notes: 'Introduce the core mission and audience.',
          elements: [
            {
              id: 's1-bar',
              type: 'shape',
              shape: 'accent-bar',
              x: 64,
              y: 168,
              width: 72,
              height: 6,
              fill: SLIDE_THEMES.studio.accent,
              stroke: 'transparent',
              strokeWidth: 0,
              zIndex: 1,
            },
            {
              id: 's1-title',
              type: 'text',
              text: 'Real-Time Workspace for Modern Teams',
              x: 64,
              y: 196,
              width: 780,
              height: 112,
              fontSize: 46,
              fontWeight: 'bold',
              fontFamily: 'display',
              color: '#0F172A',
              align: 'left',
              zIndex: 2,
            },
            {
              id: 's1-sub',
              type: 'text',
              text: 'Collaborative documents, presentations, and whiteboards backed by conflict-free sync.',
              x: 64,
              y: 326,
              width: 680,
              height: 64,
              fontSize: 20,
              fontWeight: 'normal',
              fontFamily: 'body',
              color: '#475569',
              align: 'left',
              zIndex: 3,
            },
          ],
        },
        {
          id: 'slide-2',
          layout: 'title-body',
          title: 'The Challenge',
          notes: 'Highlight why fragmented tools slow teams down.',
          elements: [
            {
              id: 's2-title',
              type: 'text',
              text: 'Why Fragmented Tools Stall Execution',
              x: 64,
              y: 56,
              width: 820,
              height: 58,
              fontSize: 34,
              fontWeight: 'bold',
              fontFamily: 'display',
              color: '#0F172A',
              align: 'left',
              zIndex: 1,
            },
            {
              id: 's2-list',
              type: 'list',
              items: [
                'Specs, slide decks, and diagrams live in disconnected silos',
                'Manual file versioning creates duplicate copies and lost context',
                'Offline edits fail or overwrite teammates when reconnecting',
              ],
              ordered: false,
              x: 64,
              y: 148,
              width: 810,
              height: 260,
              fontSize: 22,
              color: '#334155',
              lineHeight: 1.65,
              zIndex: 2,
            },
          ],
        },
        {
          id: 'slide-3',
          layout: 'metric',
          title: 'Key Metrics',
          notes: 'Summarize target latency and reliability goals.',
          elements: [
            {
              id: 's3-title',
              type: 'text',
              text: 'Designed for Speed and Reliability',
              x: 64,
              y: 56,
              width: 820,
              height: 56,
              fontSize: 34,
              fontWeight: 'bold',
              fontFamily: 'display',
              color: '#0F172A',
              align: 'left',
              zIndex: 1,
            },
            {
              id: 's3-c1-bg',
              type: 'shape',
              shape: 'rounded-rect',
              x: 64,
              y: 156,
              width: 260,
              height: 220,
              fill: '#EFF6FF',
              stroke: '#BFDBFE',
              strokeWidth: 1,
              borderRadius: 12,
              zIndex: 1,
            },
            {
              id: 's3-c1-num',
              type: 'text',
              text: '< 40 ms',
              x: 88,
              y: 204,
              width: 212,
              height: 60,
              fontSize: 40,
              fontWeight: 'bold',
              fontFamily: 'display',
              color: '#1D4ED8',
              align: 'left',
              zIndex: 2,
            },
            {
              id: 's3-c1-lbl',
              type: 'text',
              text: 'Median edge sync latency across collaborators',
              x: 88,
              y: 274,
              width: 212,
              height: 64,
              fontSize: 16,
              fontWeight: 'normal',
              fontFamily: 'body',
              color: '#475569',
              align: 'left',
              zIndex: 2,
            },
            {
              id: 's3-c2-bg',
              type: 'shape',
              shape: 'rounded-rect',
              x: 350,
              y: 156,
              width: 260,
              height: 220,
              fill: '#F0FDFA',
              stroke: '#99F6E4',
              strokeWidth: 1,
              borderRadius: 12,
              zIndex: 1,
            },
            {
              id: 's3-c2-num',
              type: 'text',
              text: '100%',
              x: 374,
              y: 204,
              width: 212,
              height: 60,
              fontSize: 40,
              fontWeight: 'bold',
              fontFamily: 'display',
              color: '#0F766E',
              align: 'left',
              zIndex: 2,
            },
            {
              id: 's3-c2-lbl',
              type: 'text',
              text: 'Offline-first persistence with automatic CRDT merge',
              x: 374,
              y: 274,
              width: 212,
              height: 64,
              fontSize: 16,
              fontWeight: 'normal',
              fontFamily: 'body',
              color: '#475569',
              align: 'left',
              zIndex: 2,
            },
            {
              id: 's3-c3-bg',
              type: 'shape',
              shape: 'rounded-rect',
              x: 636,
              y: 156,
              width: 260,
              height: 220,
              fill: '#FFF7ED',
              stroke: '#FED7AA',
              strokeWidth: 1,
              borderRadius: 12,
              zIndex: 1,
            },
            {
              id: 's3-c3-num',
              type: 'text',
              text: '3-in-1',
              x: 660,
              y: 204,
              width: 212,
              height: 60,
              fontSize: 40,
              fontWeight: 'bold',
              fontFamily: 'display',
              color: '#C2410C',
              align: 'left',
              zIndex: 2,
            },
            {
              id: 's3-c3-lbl',
              type: 'text',
              text: 'Docs, slide decks, and whiteboards in one RBAC model',
              x: 660,
              y: 274,
              width: 212,
              height: 64,
              fontSize: 16,
              fontWeight: 'normal',
              fontFamily: 'body',
              color: '#475569',
              align: 'left',
              zIndex: 2,
            },
          ],
        },
        {
          id: 'slide-4',
          layout: 'two-column',
          title: 'Next Steps',
          notes: 'Close with immediate roadmap.',
          elements: [
            {
              id: 's4-title',
              type: 'text',
              text: 'Roadmap & Next Steps',
              x: 64,
              y: 56,
              width: 820,
              height: 56,
              fontSize: 34,
              fontWeight: 'bold',
              fontFamily: 'display',
              color: '#0F172A',
              align: 'left',
              zIndex: 1,
            },
            {
              id: 's4-left-h',
              type: 'text',
              text: 'Now Shipping',
              x: 64,
              y: 146,
              width: 380,
              height: 36,
              fontSize: 20,
              fontWeight: 'semibold',
              fontFamily: 'display',
              color: '#1D4ED8',
              align: 'left',
              zIndex: 2,
            },
            {
              id: 's4-left-list',
              type: 'list',
              items: [
                'Live multiplayer cursors and presence',
                'Named snapshots with one-click restore',
                'Native .pptx, SVG, and PNG exports',
              ],
              ordered: false,
              x: 64,
              y: 194,
              width: 380,
              height: 220,
              fontSize: 18,
              color: '#334155',
              lineHeight: 1.6,
              zIndex: 2,
            },
            {
              id: 's4-right-h',
              type: 'text',
              text: 'Coming Next',
              x: 504,
              y: 146,
              width: 380,
              height: 36,
              fontSize: 20,
              fontWeight: 'semibold',
              fontFamily: 'display',
              color: '#0F766E',
              align: 'left',
              zIndex: 2,
            },
            {
              id: 's4-right-list',
              type: 'list',
              items: [
                'Inline threaded comments in documents',
                'Custom brand themes for slide decks',
                'Connector snapping on whiteboard shapes',
              ],
              ordered: false,
              x: 504,
              y: 194,
              width: 380,
              height: 220,
              fontSize: 18,
              color: '#334155',
              lineHeight: 1.6,
              zIndex: 2,
            },
          ],
        },
      ],
    };
  }

  if (templateId === 'sprint-review') {
    return {
      meta: { themeId: 'vermilion', aspectRatio: '16:9', version: 1 },
      slides: [
        {
          id: 'sr-1',
          layout: 'title',
          title: 'Sprint Review',
          elements: [
            {
              id: 'sr1-bar',
              type: 'shape',
              shape: 'accent-bar',
              x: 64,
              y: 180,
              width: 72,
              height: 6,
              fill: SLIDE_THEMES.vermilion.accent,
              stroke: 'transparent',
              strokeWidth: 0,
              zIndex: 1,
            },
            {
              id: 'sr1-title',
              type: 'text',
              text: 'Sprint Review & Demo',
              x: 64,
              y: 208,
              width: 760,
              height: 76,
              fontSize: 48,
              fontWeight: 'bold',
              fontFamily: 'display',
              color: '#0F172A',
              align: 'left',
              zIndex: 2,
            },
            {
              id: 'sr1-sub',
              type: 'text',
              text: 'Add sprint number, date range, and team leads',
              x: 64,
              y: 298,
              width: 640,
              height: 44,
              fontSize: 20,
              fontWeight: 'normal',
              fontFamily: 'body',
              color: '#475569',
              align: 'left',
              zIndex: 3,
            },
          ],
        },
        {
          id: 'sr-2',
          layout: 'title-body',
          title: 'Shipped Highlights',
          elements: [
            {
              id: 'sr2-title',
              type: 'text',
              text: 'Shipped Highlights',
              x: 64,
              y: 56,
              width: 820,
              height: 54,
              fontSize: 34,
              fontWeight: 'bold',
              fontFamily: 'display',
              color: '#0F172A',
              align: 'left',
              zIndex: 1,
            },
            {
              id: 'sr2-list',
              type: 'list',
              items: [
                'Completed end-to-end authentication and workspace RBAC',
                'Launched real-time room chat with live broadcast events',
                'Reduced build bundle size and improved cold load time',
              ],
              ordered: true,
              x: 64,
              y: 148,
              width: 810,
              height: 260,
              fontSize: 22,
              color: '#334155',
              lineHeight: 1.65,
              zIndex: 2,
            },
          ],
        },
        {
          id: 'sr-3',
          layout: 'title-body',
          title: 'Up Next',
          elements: [
            {
              id: 'sr3-title',
              type: 'text',
              text: 'Focus for Next Sprint',
              x: 64,
              y: 56,
              width: 820,
              height: 54,
              fontSize: 34,
              fontWeight: 'bold',
              fontFamily: 'display',
              color: '#0F172A',
              align: 'left',
              zIndex: 1,
            },
            {
              id: 'sr3-list',
              type: 'list',
              items: [
                'Finalize keyboard shortcuts and accessibility audit',
                'Add automated E2E coverage across offline reconnect flows',
                'Prepare production deployment checklist',
              ],
              ordered: false,
              x: 64,
              y: 148,
              width: 810,
              height: 260,
              fontSize: 22,
              color: '#334155',
              lineHeight: 1.65,
              zIndex: 2,
            },
          ],
        },
      ],
    };
  }

  // blank
  return {
    meta: { themeId: 'studio', aspectRatio: '16:9', version: 1 },
    slides: [
      {
        id: 'slide-1',
        layout: 'title',
        title: 'Title Slide',
        elements: [
          {
            id: 'b1-title',
            type: 'text',
            text: 'Untitled Presentation',
            x: 80,
            y: 196,
            width: 800,
            height: 76,
            fontSize: 48,
            fontWeight: 'bold',
            fontFamily: 'display',
            color: '#0F172A',
            align: 'center',
            zIndex: 1,
          },
          {
            id: 'b1-sub',
            type: 'text',
            text: 'Click to edit subtitle or add elements from the toolbar',
            x: 160,
            y: 288,
            width: 640,
            height: 44,
            fontSize: 20,
            fontWeight: 'normal',
            fontFamily: 'body',
            color: '#475569',
            align: 'center',
            zIndex: 2,
          },
        ],
      },
    ],
  };
}

function populatePptxDoc(ydoc: Y.Doc, templateId: string): void {
  const slides = ydoc.getArray<SlideData>('slides');
  if (slides.length > 0) return;

  const metaMap = ydoc.getMap<unknown>('meta');
  const seed = buildPptxSeeds(templateId);

  metaMap.set('themeId', seed.meta.themeId);
  metaMap.set('aspectRatio', seed.meta.aspectRatio);
  metaMap.set('version', seed.meta.version);
  slides.insert(0, seed.slides);
}

// ---------------------------------------------------------------------------
// Whiteboard starter seeds
// ---------------------------------------------------------------------------

function buildWhiteboardSeeds(templateId: string): WbElement[] {
  const now = Date.now();

  if (templateId === 'architecture-flow') {
    return [
      {
        id: 'wb-client',
        type: 'rect',
        x: 120,
        y: 200,
        width: 190,
        height: 92,
        stroke: '#1D4ED8',
        fill: '#EFF6FF',
        strokeWidth: 2,
        opacity: 1,
        fontSize: 16,
        text: 'Web Client\n(React + Yjs)',
        updatedAt: now,
      },
      {
        id: 'wb-arrow-1',
        type: 'arrow',
        x: 310,
        y: 246,
        width: 90,
        height: 0,
        stroke: '#475569',
        fill: 'transparent',
        strokeWidth: 2,
        opacity: 1,
        points: [
          { x: 0, y: 0 },
          { x: 90, y: 0 },
        ],
        updatedAt: now,
      },
      {
        id: 'wb-worker',
        type: 'rect',
        x: 400,
        y: 200,
        width: 190,
        height: 92,
        stroke: '#0F766E',
        fill: '#F0FDFA',
        strokeWidth: 2,
        opacity: 1,
        fontSize: 16,
        text: 'Edge Worker\n(Hono + RBAC)',
        updatedAt: now,
      },
      {
        id: 'wb-arrow-2',
        type: 'arrow',
        x: 590,
        y: 224,
        width: 100,
        height: -58,
        stroke: '#475569',
        fill: 'transparent',
        strokeWidth: 2,
        opacity: 1,
        points: [
          { x: 0, y: 0 },
          { x: 100, y: -58 },
        ],
        updatedAt: now,
      },
      {
        id: 'wb-do',
        type: 'rect',
        x: 690,
        y: 120,
        width: 210,
        height: 92,
        stroke: '#C2410C',
        fill: '#FFF7ED',
        strokeWidth: 2,
        opacity: 1,
        fontSize: 16,
        text: 'CollabRoom DO\n(SQLite + WS)',
        updatedAt: now,
      },
      {
        id: 'wb-arrow-3',
        type: 'arrow',
        x: 590,
        y: 268,
        width: 100,
        height: 62,
        stroke: '#475569',
        fill: 'transparent',
        strokeWidth: 2,
        opacity: 1,
        points: [
          { x: 0, y: 0 },
          { x: 100, y: 62 },
        ],
        updatedAt: now,
      },
      {
        id: 'wb-d1',
        type: 'rect',
        x: 690,
        y: 288,
        width: 210,
        height: 92,
        stroke: '#334155',
        fill: '#F1F5F9',
        strokeWidth: 2,
        opacity: 1,
        fontSize: 16,
        text: 'D1 Database\n(Users & Snapshots)',
        updatedAt: now,
      },
      {
        id: 'wb-note',
        type: 'sticky',
        x: 120,
        y: 344,
        width: 220,
        height: 120,
        stroke: '#B45309',
        fill: '#FEF08A',
        strokeWidth: 1,
        opacity: 1,
        fontSize: 14,
        text: 'Offline edits persist in IndexedDB and merge automatically on reconnect.',
        updatedAt: now,
      },
    ];
  }

  if (templateId === 'retro-board') {
    return [
      {
        id: 'retro-h1',
        type: 'text',
        x: 100,
        y: 110,
        width: 220,
        height: 40,
        stroke: '#15803D',
        fill: 'transparent',
        strokeWidth: 0,
        opacity: 1,
        fontSize: 22,
        text: 'What Went Well',
        updatedAt: now,
      },
      {
        id: 'retro-s1',
        type: 'sticky',
        x: 100,
        y: 170,
        width: 220,
        height: 150,
        stroke: '#15803D',
        fill: '#BBF7D0',
        strokeWidth: 1,
        opacity: 1,
        fontSize: 15,
        text: 'Add a win from this sprint here.',
        updatedAt: now,
      },
      {
        id: 'retro-h2',
        type: 'text',
        x: 380,
        y: 110,
        width: 220,
        height: 40,
        stroke: '#B45309',
        fill: 'transparent',
        strokeWidth: 0,
        opacity: 1,
        fontSize: 22,
        text: 'What To Improve',
        updatedAt: now,
      },
      {
        id: 'retro-s2',
        type: 'sticky',
        x: 380,
        y: 170,
        width: 220,
        height: 150,
        stroke: '#B45309',
        fill: '#FEF08A',
        strokeWidth: 1,
        opacity: 1,
        fontSize: 15,
        text: 'Capture friction or unclear handoffs.',
        updatedAt: now,
      },
      {
        id: 'retro-h3',
        type: 'text',
        x: 660,
        y: 110,
        width: 220,
        height: 40,
        stroke: '#1D4ED8',
        fill: 'transparent',
        strokeWidth: 0,
        opacity: 1,
        fontSize: 22,
        text: 'Action Items',
        updatedAt: now,
      },
      {
        id: 'retro-s3',
        type: 'sticky',
        x: 660,
        y: 170,
        width: 220,
        height: 150,
        stroke: '#1D4ED8',
        fill: '#BFDBFE',
        strokeWidth: 1,
        opacity: 1,
        fontSize: 15,
        text: 'Assign one concrete owner per action.',
        updatedAt: now,
      },
    ];
  }

  return [];
}

function populateWhiteboardDoc(ydoc: Y.Doc, templateId: string): void {
  const elementsMap = ydoc.getMap<WbElement>('elements');
  if (elementsMap.size > 0) return;

  const orderArray = ydoc.getArray<string>('order');
  const metaMap = ydoc.getMap<unknown>('meta');
  const seed = buildWhiteboardSeeds(templateId);

  metaMap.set('background', '#FFFFFF');
  metaMap.set('gridEnabled', true);
  metaMap.set('version', 1);

  for (const el of seed) {
    elementsMap.set(el.id, el);
    orderArray.push([el.id]);
  }
}

// ---------------------------------------------------------------------------
// Unified entry point for both server and client
// ---------------------------------------------------------------------------

export function seedDocFromMarkdown(ydoc: Y.Doc, markdown: string): void {
  const fragment = ydoc.getXmlFragment('default');
  if (fragment.length > 0) return;

  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const elements: Y.XmlElement[] = [];
  let inCode = false;
  let codeLines: string[] = [];
  let bulletItems: string[] = [];
  let orderedItems: string[] = [];

  const flushLists = () => {
    if (bulletItems.length > 0) {
      const list = new Y.XmlElement('bulletList');
      list.insert(
        0,
        bulletItems.map((txt) => {
          const li = new Y.XmlElement('listItem');
          const p = new Y.XmlElement('paragraph');
          p.insert(0, [new Y.XmlText(txt)]);
          li.insert(0, [p]);
          return li;
        }),
      );
      elements.push(list);
      bulletItems = [];
    }
    if (orderedItems.length > 0) {
      const list = new Y.XmlElement('orderedList');
      list.insert(
        0,
        orderedItems.map((txt) => {
          const li = new Y.XmlElement('listItem');
          const p = new Y.XmlElement('paragraph');
          p.insert(0, [new Y.XmlText(txt)]);
          li.insert(0, [p]);
          return li;
        }),
      );
      elements.push(list);
      orderedItems = [];
    }
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (trimmed.startsWith('```')) {
      flushLists();
      if (inCode) {
        const code = new Y.XmlElement('codeBlock');
        code.insert(0, [new Y.XmlText(codeLines.join('\n'))]);
        elements.push(code);
        codeLines = [];
        inCode = false;
      } else {
        inCode = true;
      }
      continue;
    }

    if (inCode) {
      codeLines.push(rawLine);
      continue;
    }

    if (!trimmed) {
      flushLists();
      continue;
    }

    const headingMatch = /^(#{1,3})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      flushLists();
      const h = new Y.XmlElement('heading');
      h.setAttribute('level', String(headingMatch[1].length));
      h.insert(0, [new Y.XmlText(headingMatch[2].trim())]);
      elements.push(h);
      continue;
    }

    const bulletMatch = /^[-*+]\s+(.+)$/.exec(trimmed);
    if (bulletMatch) {
      if (orderedItems.length > 0) flushLists();
      bulletItems.push(bulletMatch[1].trim());
      continue;
    }

    const orderedMatch = /^\d+\.\s+(.+)$/.exec(trimmed);
    if (orderedMatch) {
      if (bulletItems.length > 0) flushLists();
      orderedItems.push(orderedMatch[1].trim());
      continue;
    }

    if (trimmed.startsWith('> ')) {
      flushLists();
      const quote = new Y.XmlElement('blockquote');
      const p = new Y.XmlElement('paragraph');
      p.insert(0, [new Y.XmlText(trimmed.slice(2).trim())]);
      quote.insert(0, [p]);
      elements.push(quote);
      continue;
    }

    flushLists();
    const p = new Y.XmlElement('paragraph');
    p.insert(0, [new Y.XmlText(trimmed)]);
    elements.push(p);
  }

  flushLists();
  if (inCode && codeLines.length > 0) {
    const code = new Y.XmlElement('codeBlock');
    code.insert(0, [new Y.XmlText(codeLines.join('\n'))]);
    elements.push(code);
  }

  if (elements.length === 0) {
    const p = new Y.XmlElement('paragraph');
    elements.push(p);
  }

  ydoc.transact(() => {
    fragment.insert(0, elements);
  }, 'markdown-import');
}

export function seedYDocFromTemplate(
  ydoc: Y.Doc,
  type: DocumentType,
  templateId = 'blank',
): void {
  ydoc.transact(() => {
    if (type === 'doc') {
      populateDocFragment(ydoc, templateId);
    } else if (type === 'pptx') {
      populatePptxDoc(ydoc, templateId);
    } else if (type === 'whiteboard') {
      populateWhiteboardDoc(ydoc, templateId);
    }
  }, 'template-seed');
}
