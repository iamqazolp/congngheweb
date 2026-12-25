// ---------------------------------------------------------------------------
// PPTX / Slide Deck Data Models (stored inside Y.Doc)
//
// Y.Doc structure:
//   meta: Y.Map<unknown>       -> { themeId, aspectRatio, version }
//   slides: Y.Array<SlideData> -> ordered slides (or plain JSON objects cloned on edit)
//   slideOrder: Y.Array<string> (optional; index order of `slides` is canonical)
// ---------------------------------------------------------------------------

export type SlideLayout =
  | 'title'
  | 'title-body'
  | 'two-column'
  | 'metric'
  | 'quote'
  | 'blank';

export type SlideElementType = 'text' | 'shape' | 'image' | 'list';

export type SlideShapeKind = 'rect' | 'rounded-rect' | 'ellipse' | 'line' | 'accent-bar';

export interface SlideTheme {
  id: string;
  name: string;
  background: string;
  surface: string;
  ink: string;
  mutedInk: string;
  accent: string;
  accentSoft: string;
  fontDisplay: string;
  fontBody: string;
}

export const SLIDE_THEMES: Record<string, SlideTheme> = {
  studio: {
    id: 'studio',
    name: 'Studio Light',
    background: '#FFFFFF',
    surface: '#F7F8FA',
    ink: '#0F172A',
    mutedInk: '#475569',
    accent: '#1D4ED8',
    accentSoft: '#EFF6FF',
    fontDisplay: 'Bricolage Grotesque',
    fontBody: 'IBM Plex Sans',
  },
  vermilion: {
    id: 'vermilion',
    name: 'Editorial Vermilion',
    background: '#FFFFFF',
    surface: '#FFF7ED',
    ink: '#0F172A',
    mutedInk: '#475569',
    accent: '#C2410C',
    accentSoft: '#FFEDD5',
    fontDisplay: 'Bricolage Grotesque',
    fontBody: 'IBM Plex Sans',
  },
  teal: {
    id: 'teal',
    name: 'Technical Teal',
    background: '#FFFFFF',
    surface: '#F0FDFA',
    ink: '#0F172A',
    mutedInk: '#475569',
    accent: '#0F766E',
    accentSoft: '#CCFBF1',
    fontDisplay: 'Bricolage Grotesque',
    fontBody: 'IBM Plex Sans',
  },
  slate: {
    id: 'slate',
    name: 'Dark Slate',
    background: '#0F172A',
    surface: '#1E293B',
    ink: '#F8FAFC',
    mutedInk: '#CBD5E1',
    accent: '#60A5FA',
    accentSoft: '#1E3A8A',
    fontDisplay: 'Bricolage Grotesque',
    fontBody: 'IBM Plex Sans',
  },
};

export const SLIDE_WIDTH = 960;
export const SLIDE_HEIGHT = 540;

export interface SlideElementBase {
  id: string;
  type: SlideElementType;
  x: number; // px in 960x540 stage space
  y: number;
  width: number;
  height: number;
  rotation?: number;
  opacity?: number;
  zIndex: number;
}

export interface SlideTextElement extends SlideElementBase {
  type: 'text';
  text: string;
  fontSize: number;
  fontWeight: 'normal' | 'medium' | 'semibold' | 'bold';
  fontFamily?: 'display' | 'body' | 'mono';
  color: string;
  align: 'left' | 'center' | 'right';
  verticalAlign?: 'top' | 'middle' | 'bottom';
  backgroundColor?: string;
}

export interface SlideListElement extends SlideElementBase {
  type: 'list';
  items: string[];
  ordered: boolean;
  fontSize: number;
  color: string;
  lineHeight?: number;
}

export interface SlideShapeElement extends SlideElementBase {
  type: 'shape';
  shape: SlideShapeKind;
  fill: string;
  stroke: string;
  strokeWidth: number;
  borderRadius?: number;
}

export interface SlideImageElement extends SlideElementBase {
  type: 'image';
  src: string; // URL or data URI
  alt: string;
  fit: 'cover' | 'contain';
}

export type SlideElement =
  | SlideTextElement
  | SlideListElement
  | SlideShapeElement
  | SlideImageElement;

export interface SlideData {
  id: string;
  layout: SlideLayout;
  title: string;
  background?: string;
  notes?: string;
  elements: SlideElement[];
}

export interface DeckMeta {
  themeId: string;
  aspectRatio: '16:9';
  version: number;
}

// ---------------------------------------------------------------------------
// Whiteboard Data Models (stored inside Y.Doc)
//
// Y.Doc structure:
//   elements: Y.Map<WbElement> -> keyed by element id
//   order: Y.Array<string>     -> z-order list of element ids
//   meta: Y.Map<unknown>       -> { background, gridEnabled, version }
// ---------------------------------------------------------------------------

export type WbElementType =
  | 'rect'
  | 'ellipse'
  | 'diamond'
  | 'line'
  | 'arrow'
  | 'pen'
  | 'sticky'
  | 'text'
  | 'image';

export type WbTool = 'select' | 'hand' | WbElementType | 'eraser';

export interface WbPoint {
  x: number;
  y: number;
}

export interface WbElement {
  id: string;
  type: WbElementType;
  x: number;
  y: number;
  width: number;
  height: number;
  stroke: string;
  fill: string;
  strokeWidth: number;
  opacity: number;
  fontSize?: number;
  text?: string;
  src?: string;
  points?: WbPoint[]; // relative to (x, y) for pen, line, arrow
  rotation?: number;
  createdBy?: string;
  updatedAt: number;
}

export interface WbViewport {
  x: number;
  y: number;
  zoom: number;
}

export const WB_STICKY_COLORS = [
  '#FEF08A', // Sun
  '#BFDBFE', // Sky
  '#BBF7D0', // Mint
  '#FED7AA', // Peach
  '#FECDD3', // Rose
  '#E2E8F0', // Mist
] as const;

export const WB_STROKE_COLORS = [
  '#0F172A',
  '#1D4ED8',
  '#0F766E',
  '#C2410C',
  '#15803D',
  '#B91C1C',
  '#64748B',
] as const;
