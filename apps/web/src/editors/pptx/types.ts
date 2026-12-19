import {
  SLIDE_HEIGHT,
  SLIDE_THEMES,
  SLIDE_WIDTH,
  type SlideData,
  type SlideElement,
  type SlideImageElement,
  type SlideLayout,
  type SlideListElement,
  type SlideShapeElement,
  type SlideShapeKind,
  type SlideTextElement,
  type SlideTheme,
} from '@collabstudio/shared';

export { SLIDE_WIDTH, SLIDE_HEIGHT, SLIDE_THEMES };
export type { SlideLayout, SlideTheme };

/**
 * Extended shape kinds supported in the PPTX editor.
 * Preserves full compatibility with `SlideShapeKind` from `@collabstudio/shared`.
 */
export type PptxShapeKind = SlideShapeKind | 'triangle' | 'arrow';

export interface PptxTextElement extends SlideTextElement {
  fontStyle?: 'normal' | 'italic';
}

export interface PptxListElement extends SlideListElement {
  fontWeight?: 'normal' | 'medium' | 'semibold' | 'bold';
  fontStyle?: 'normal' | 'italic';
  align?: 'left' | 'center' | 'right';
}

export interface PptxShapeElement extends Omit<SlideShapeElement, 'shape'> {
  shape: PptxShapeKind;
  text?: string;
  fontSize?: number;
  fontWeight?: 'normal' | 'medium' | 'semibold' | 'bold';
  fontStyle?: 'normal' | 'italic';
  color?: string;
  align?: 'left' | 'center' | 'right';
}

export type PptxImageElement = SlideImageElement;

export type PptxSlideElement =
  | PptxTextElement
  | PptxListElement
  | PptxShapeElement
  | PptxImageElement;

export interface PptxSlideData extends Omit<SlideData, 'elements'> {
  elements: PptxSlideElement[];
}

export interface StudioThemePreset extends SlideTheme {
  subtitle: string;
}

export const STUDIO_THEME_PRESETS: StudioThemePreset[] = [
  {
    ...SLIDE_THEMES.studio,
    name: 'Clean Studio',
    subtitle: 'Crisp white & cobalt',
  },
  {
    id: 'slate-ink',
    name: 'Slate Ink',
    subtitle: 'Cool neutral & slate',
    background: '#F1F5F9',
    surface: '#FFFFFF',
    ink: '#0F172A',
    mutedInk: '#475569',
    accent: '#334155',
    accentSoft: '#E2E8F0',
    fontDisplay: 'Bricolage Grotesque',
    fontBody: 'IBM Plex Sans',
  },
  {
    id: 'cobalt-editorial',
    name: 'Cobalt Editorial',
    subtitle: 'Soft sky & deep cobalt',
    background: '#EFF6FF',
    surface: '#FFFFFF',
    ink: '#0F172A',
    mutedInk: '#334155',
    accent: '#1D4ED8',
    accentSoft: '#DBEAFE',
    fontDisplay: 'Bricolage Grotesque',
    fontBody: 'IBM Plex Sans',
  },
  {
    ...SLIDE_THEMES.vermilion,
    id: 'vermilion-accent',
    name: 'Vermilion Accent',
    subtitle: 'White & PPTX vermilion',
  },
  {
    id: 'deep-navy',
    name: 'Deep Navy',
    subtitle: 'Midnight ink & sky',
    background: '#0F172A',
    surface: '#1E293B',
    ink: '#F8FAFC',
    mutedInk: '#CBD5E1',
    accent: '#60A5FA',
    accentSoft: '#1E3A8A',
    fontDisplay: 'Bricolage Grotesque',
    fontBody: 'IBM Plex Sans',
  },
];

export const TEXT_COLOR_SWATCHES = [
  '#0F172A',
  '#334155',
  '#475569',
  '#64748B',
  '#FFFFFF',
  '#1D4ED8',
  '#C2410C',
  '#0F766E',
  '#15803D',
  '#B45309',
  '#B91C1C',
] as const;

export const FILL_COLOR_SWATCHES = [
  'transparent',
  '#FFFFFF',
  '#F7F8FA',
  '#ECEFF4',
  '#0F172A',
  '#1E293B',
  '#EFF6FF',
  '#DBEAFE',
  '#1D4ED8',
  '#FFF7ED',
  '#FED7AA',
  '#C2410C',
  '#F0FDFA',
  '#CCFBF1',
  '#0F766E',
  '#F0FDF4',
  '#FFFBEB',
  '#FEF2F2',
] as const;

export const STROKE_COLOR_SWATCHES = [
  'transparent',
  '#0F172A',
  '#475569',
  '#94A3B8',
  '#CBD5E1',
  '#E2E8F0',
  '#1D4ED8',
  '#BFDBFE',
  '#C2410C',
  '#FED7AA',
  '#0F766E',
  '#99F6E4',
] as const;

export const BACKGROUND_SWATCHES = [
  '#FFFFFF',
  '#F7F8FA',
  '#F1F5F9',
  '#EFF6FF',
  '#FFF7ED',
  '#F0FDFA',
  '#F0FDF4',
  '#0F172A',
  '#1E293B',
] as const;

export const LAYOUT_OPTIONS: Array<{
  id: SlideLayout;
  label: string;
  description: string;
}> = [
  { id: 'title', label: 'Title Slide', description: 'Hero heading & subtitle' },
  { id: 'title-body', label: 'Title & Content', description: 'Heading with bullet points' },
  { id: 'two-column', label: 'Two Columns', description: 'Side-by-side comparison' },
  { id: 'metric', label: 'Key Metrics', description: 'Three KPI highlight tiles' },
  { id: 'quote', label: 'Quote', description: 'Editorial pull quote' },
  { id: 'blank', label: 'Blank', description: 'Clean empty canvas' },
];

export const SHAPE_OPTIONS: Array<{
  id: PptxShapeKind;
  label: string;
}> = [
  { id: 'rect', label: 'Rectangle' },
  { id: 'rounded-rect', label: 'Rounded Rect' },
  { id: 'ellipse', label: 'Ellipse' },
  { id: 'triangle', label: 'Triangle' },
  { id: 'arrow', label: 'Right Arrow' },
  { id: 'line', label: 'Line' },
];

export const FONT_SIZE_PRESETS = [12, 14, 16, 18, 20, 24, 28, 34, 40, 48, 56, 64, 72] as const;

export function makeId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}-${rand}`;
}

export function cloneValue<T>(value: T): T {
  if (typeof structuredClone === 'function') {
    return structuredClone(value);
  }
  return JSON.parse(JSON.stringify(value)) as T;
}

export function resolveTheme(themeId?: string): StudioThemePreset {
  if (!themeId) return STUDIO_THEME_PRESETS[0];
  const matched = STUDIO_THEME_PRESETS.find((t) => t.id === themeId);
  if (matched) return matched;
  if (themeId === 'slate') return STUDIO_THEME_PRESETS[4];
  if (themeId === 'vermilion') return STUDIO_THEME_PRESETS[3];
  return STUDIO_THEME_PRESETS[0];
}

export function getSlideFontFamily(family?: 'display' | 'body' | 'mono'): string {
  if (family === 'display') return '"Bricolage Grotesque", system-ui, sans-serif';
  if (family === 'mono') return '"JetBrains Mono", ui-monospace, SFMono-Regular, monospace';
  return '"IBM Plex Sans", system-ui, -apple-system, sans-serif';
}

export function deriveSlideTitle(slide: PptxSlideData, index: number): string {
  const firstText = slide.elements.find(
    (el): el is PptxTextElement => el.type === 'text' && el.text.trim().length > 0,
  );
  if (firstText) {
    const clean = firstText.text.replace(/\s+/g, ' ').trim();
    return clean.length > 36 ? `${clean.slice(0, 35)}…` : clean;
  }
  if (slide.title?.trim()) return slide.title.trim();
  return `Slide ${index + 1}`;
}

export function isColorDark(hex?: string): boolean {
  if (!hex || hex === 'transparent') return false;
  const cleaned = hex.replace('#', '');
  if (cleaned.length !== 6 && cleaned.length !== 3) return false;
  const full =
    cleaned.length === 3
      ? cleaned
          .split('')
          .map((c) => c + c)
          .join('')
      : cleaned;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return false;
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance < 0.5;
}

export function normalizeHex(hex: string, fallback = '#0F172A'): string {
  if (!hex || hex === 'transparent') return fallback;
  const raw = hex.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(raw)) return raw.toUpperCase();
  if (/^#[0-9a-fA-F]{3}$/.test(raw)) {
    const expanded = raw
      .slice(1)
      .split('')
      .map((c) => c + c)
      .join('');
    return `#${expanded.toUpperCase()}`;
  }
  return fallback;
}

export function createSlideFromLayout(
  layout: SlideLayout,
  themeId?: string,
  slideNumber = 1,
): PptxSlideData {
  const theme = resolveTheme(themeId);
  const slideId = makeId('slide');
  const dark = isColorDark(theme.background);
  const cardBorder = dark ? '#334155' : '#CBD5E1';

  if (layout === 'title') {
    return {
      id: slideId,
      layout: 'title',
      title: slideNumber === 1 ? 'Title Slide' : `Title ${slideNumber}`,
      background: theme.background,
      notes: '',
      elements: [
        {
          id: makeId('el'),
          type: 'shape',
          shape: 'accent-bar',
          x: 64,
          y: 172,
          width: 72,
          height: 6,
          fill: theme.accent,
          stroke: 'transparent',
          strokeWidth: 0,
          zIndex: 1,
        },
        {
          id: makeId('el'),
          type: 'text',
          text: slideNumber === 1 ? 'Untitled Presentation' : 'Section Title',
          x: 64,
          y: 198,
          width: 820,
          height: 92,
          fontSize: 48,
          fontWeight: 'bold',
          fontFamily: 'display',
          color: theme.ink,
          align: 'left',
          verticalAlign: 'middle',
          zIndex: 2,
        },
        {
          id: makeId('el'),
          type: 'text',
          text: 'Double-click any text to edit or insert elements from the toolbar',
          x: 64,
          y: 302,
          width: 680,
          height: 52,
          fontSize: 20,
          fontWeight: 'normal',
          fontFamily: 'body',
          color: theme.mutedInk,
          align: 'left',
          verticalAlign: 'top',
          zIndex: 3,
        },
      ],
    };
  }

  if (layout === 'title-body') {
    return {
      id: slideId,
      layout: 'title-body',
      title: 'Key Points',
      background: theme.background,
      notes: '',
      elements: [
        {
          id: makeId('el'),
          type: 'text',
          text: 'Slide Heading',
          x: 64,
          y: 52,
          width: 832,
          height: 58,
          fontSize: 34,
          fontWeight: 'bold',
          fontFamily: 'display',
          color: theme.ink,
          align: 'left',
          zIndex: 1,
        },
        {
          id: makeId('el'),
          type: 'shape',
          shape: 'accent-bar',
          x: 64,
          y: 118,
          width: 56,
          height: 4,
          fill: theme.accent,
          stroke: 'transparent',
          strokeWidth: 0,
          zIndex: 1,
        },
        {
          id: makeId('el'),
          type: 'list',
          items: [
            'Lead with the primary takeaway or decision',
            'Support with concrete data, context, or examples',
            'End with the next action item and owner',
          ],
          ordered: false,
          x: 64,
          y: 152,
          width: 820,
          height: 290,
          fontSize: 22,
          color: theme.mutedInk,
          lineHeight: 1.65,
          zIndex: 2,
        },
      ],
    };
  }

  if (layout === 'two-column') {
    return {
      id: slideId,
      layout: 'two-column',
      title: 'Two Columns',
      background: theme.background,
      notes: '',
      elements: [
        {
          id: makeId('el'),
          type: 'text',
          text: 'Comparison Heading',
          x: 64,
          y: 52,
          width: 832,
          height: 56,
          fontSize: 34,
          fontWeight: 'bold',
          fontFamily: 'display',
          color: theme.ink,
          align: 'left',
          zIndex: 1,
        },
        {
          id: makeId('el'),
          type: 'text',
          text: 'Column One',
          x: 64,
          y: 142,
          width: 392,
          height: 38,
          fontSize: 20,
          fontWeight: 'semibold',
          fontFamily: 'display',
          color: theme.accent,
          align: 'left',
          zIndex: 2,
        },
        {
          id: makeId('el'),
          type: 'list',
          items: [
            'First supporting point for option A',
            'Key advantage or tradeoff',
            'Estimated effort or timeline',
          ],
          ordered: false,
          x: 64,
          y: 192,
          width: 392,
          height: 260,
          fontSize: 18,
          color: theme.mutedInk,
          lineHeight: 1.6,
          zIndex: 2,
        },
        {
          id: makeId('el'),
          type: 'shape',
          shape: 'line',
          x: 479,
          y: 148,
          width: 2,
          height: 300,
          fill: 'transparent',
          stroke: cardBorder,
          strokeWidth: 1,
          zIndex: 1,
        },
        {
          id: makeId('el'),
          type: 'text',
          text: 'Column Two',
          x: 504,
          y: 142,
          width: 392,
          height: 38,
          fontSize: 20,
          fontWeight: 'semibold',
          fontFamily: 'display',
          color: theme.ink,
          align: 'left',
          zIndex: 2,
        },
        {
          id: makeId('el'),
          type: 'list',
          items: [
            'First supporting point for option B',
            'Key advantage or tradeoff',
            'Estimated effort or timeline',
          ],
          ordered: false,
          x: 504,
          y: 192,
          width: 392,
          height: 260,
          fontSize: 18,
          color: theme.mutedInk,
          lineHeight: 1.6,
          zIndex: 2,
        },
      ],
    };
  }

  if (layout === 'metric') {
    const kpis = [
      { value: '99.9%', label: 'Sync reliability across active sessions' },
      { value: '< 40 ms', label: 'Median edge broadcast latency' },
      { value: '3×', label: 'Faster team review cycles' },
    ];
    const elements: PptxSlideElement[] = [
      {
        id: makeId('el'),
        type: 'text',
        text: 'Key Metrics',
        x: 64,
        y: 52,
        width: 832,
        height: 56,
        fontSize: 34,
        fontWeight: 'bold',
        fontFamily: 'display',
        color: theme.ink,
        align: 'left',
        zIndex: 1,
      },
    ];
    kpis.forEach((kpi, idx) => {
      const x = 64 + idx * 284;
      elements.push(
        {
          id: makeId('el'),
          type: 'shape',
          shape: 'rounded-rect',
          x,
          y: 158,
          width: 260,
          height: 224,
          fill: theme.surface,
          stroke: cardBorder,
          strokeWidth: 1,
          borderRadius: 12,
          zIndex: 1,
        },
        {
          id: makeId('el'),
          type: 'text',
          text: kpi.value,
          x: x + 24,
          y: 204,
          width: 212,
          height: 62,
          fontSize: 40,
          fontWeight: 'bold',
          fontFamily: 'display',
          color: theme.accent,
          align: 'left',
          zIndex: 2,
        },
        {
          id: makeId('el'),
          type: 'text',
          text: kpi.label,
          x: x + 24,
          y: 276,
          width: 212,
          height: 68,
          fontSize: 16,
          fontWeight: 'normal',
          fontFamily: 'body',
          color: theme.mutedInk,
          align: 'left',
          zIndex: 2,
        },
      );
    });
    return {
      id: slideId,
      layout: 'metric',
      title: 'Key Metrics',
      background: theme.background,
      notes: '',
      elements,
    };
  }

  if (layout === 'quote') {
    return {
      id: slideId,
      layout: 'quote',
      title: 'Quote',
      background: theme.background,
      notes: '',
      elements: [
        {
          id: makeId('el'),
          type: 'shape',
          shape: 'accent-bar',
          x: 88,
          y: 158,
          width: 6,
          height: 196,
          fill: theme.accent,
          stroke: 'transparent',
          strokeWidth: 0,
          zIndex: 1,
        },
        {
          id: makeId('el'),
          type: 'text',
          text: '“Clear structure turns live collaboration into lasting decisions.”',
          x: 124,
          y: 156,
          width: 720,
          height: 140,
          fontSize: 34,
          fontWeight: 'semibold',
          fontFamily: 'display',
          fontStyle: 'italic',
          color: theme.ink,
          align: 'left',
          verticalAlign: 'middle',
          zIndex: 2,
        },
        {
          id: makeId('el'),
          type: 'text',
          text: '— Speaker Name, Role',
          x: 124,
          y: 312,
          width: 520,
          height: 40,
          fontSize: 18,
          fontWeight: 'normal',
          fontFamily: 'body',
          color: theme.mutedInk,
          align: 'left',
          zIndex: 2,
        },
      ],
    };
  }

  // blank
  return {
    id: slideId,
    layout: 'blank',
    title: `Slide ${slideNumber}`,
    background: theme.background,
    notes: '',
    elements: [],
  };
}

export function applyThemeToSlide(
  slide: PptxSlideData,
  theme: StudioThemePreset,
): PptxSlideData {
  const prevDark = isColorDark(slide.background ?? '#FFFFFF');
  const nextDark = isColorDark(theme.background);
  const modeChanged = prevDark !== nextDark;

  const updatedElements = slide.elements.map((el) => {
    if (el.type === 'text') {
      const nextColor = modeChanged
        ? el.fontSize >= 24
          ? theme.ink
          : theme.mutedInk
        : el.color;
      return { ...el, color: nextColor };
    }
    if (el.type === 'list') {
      return { ...el, color: modeChanged ? theme.mutedInk : el.color };
    }
    if (el.type === 'shape' && el.shape === 'accent-bar') {
      return { ...el, fill: theme.accent };
    }
    if (el.type === 'shape' && modeChanged && (el.shape === 'rect' || el.shape === 'rounded-rect')) {
      return {
        ...el,
        fill: el.fill === 'transparent' ? 'transparent' : theme.surface,
        stroke: el.stroke === 'transparent' ? 'transparent' : nextDark ? '#334155' : '#CBD5E1',
      };
    }
    return el;
  });

  return {
    ...slide,
    background: theme.background,
    elements: updatedElements,
  };
}

export function normalizeSlideElement(el: SlideElement | PptxSlideElement): PptxSlideElement {
  return cloneValue(el) as PptxSlideElement;
}

export function getNextZIndex(elements: PptxSlideElement[]): number {
  if (elements.length === 0) return 1;
  return Math.max(...elements.map((el) => el.zIndex ?? 0)) + 1;
}

export function createDefaultElement(
  kind: 'text' | 'list' | PptxShapeKind,
  theme: StudioThemePreset,
  zIndex: number,
): PptxSlideElement {
  if (kind === 'text') {
    return {
      id: makeId('el'),
      type: 'text',
      text: 'Double-click to edit text',
      x: 280,
      y: 224,
      width: 400,
      height: 76,
      fontSize: 24,
      fontWeight: 'normal',
      fontFamily: 'body',
      color: theme.ink,
      align: 'left',
      verticalAlign: 'top',
      zIndex,
    };
  }

  if (kind === 'list') {
    return {
      id: makeId('el'),
      type: 'list',
      items: ['First bullet point', 'Second bullet point', 'Third bullet point'],
      ordered: false,
      x: 240,
      y: 170,
      width: 480,
      height: 196,
      fontSize: 20,
      color: theme.ink,
      lineHeight: 1.6,
      zIndex,
    };
  }

  if (kind === 'line') {
    return {
      id: makeId('el'),
      type: 'shape',
      shape: 'line',
      x: 280,
      y: 268,
      width: 400,
      height: 4,
      fill: 'transparent',
      stroke: theme.ink,
      strokeWidth: 2,
      zIndex,
    };
  }

  if (kind === 'accent-bar') {
    return {
      id: makeId('el'),
      type: 'shape',
      shape: 'accent-bar',
      x: 420,
      y: 266,
      width: 120,
      height: 6,
      fill: theme.accent,
      stroke: 'transparent',
      strokeWidth: 0,
      zIndex,
    };
  }

  if (kind === 'arrow') {
    return {
      id: makeId('el'),
      type: 'shape',
      shape: 'arrow',
      x: 370,
      y: 234,
      width: 220,
      height: 72,
      fill: theme.accent,
      stroke: 'transparent',
      strokeWidth: 0,
      zIndex,
    };
  }

  if (kind === 'triangle') {
    return {
      id: makeId('el'),
      type: 'shape',
      shape: 'triangle',
      x: 400,
      y: 190,
      width: 160,
      height: 148,
      fill: theme.accentSoft,
      stroke: theme.accent,
      strokeWidth: 2,
      zIndex,
    };
  }

  if (kind === 'ellipse') {
    return {
      id: makeId('el'),
      type: 'shape',
      shape: 'ellipse',
      x: 390,
      y: 180,
      width: 180,
      height: 180,
      fill: theme.accentSoft,
      stroke: theme.accent,
      strokeWidth: 2,
      zIndex,
    };
  }

  return {
    id: makeId('el'),
    type: 'shape',
    shape: kind,
    x: 350,
    y: 190,
    width: 260,
    height: 148,
    fill: theme.accentSoft,
    stroke: theme.accent,
    strokeWidth: 1.5,
    borderRadius: kind === 'rounded-rect' ? 12 : 0,
    zIndex,
  };
}
