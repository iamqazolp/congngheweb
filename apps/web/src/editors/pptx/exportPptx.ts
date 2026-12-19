import PptxGenJS from 'pptxgenjs';
import {
  SLIDE_HEIGHT,
  SLIDE_WIDTH,
  normalizeHex,
  resolveTheme,
  type PptxImageElement,
  type PptxListElement,
  type PptxShapeElement,
  type PptxSlideData,
  type PptxTextElement,
} from './types';

const PPTX_WIDTH_IN = 10;
const PPTX_HEIGHT_IN = 5.625;

export function pxToInchesX(px: number): number {
  return (px / SLIDE_WIDTH) * PPTX_WIDTH_IN;
}

export function pxToInchesY(px: number): number {
  return (px / SLIDE_HEIGHT) * PPTX_HEIGHT_IN;
}

function pxFontToPt(px: number): number {
  // 960px maps to 10in = 720pt -> 1px ≈ 0.75pt
  return Math.max(8, Math.round(px * 0.75));
}

function toPptxColor(hex?: string, fallback = '0F172A'): string {
  if (!hex || hex === 'transparent') return fallback;
  return normalizeHex(hex, `#${fallback}`).slice(1);
}

function opacityToTransparency(opacity?: number): number | undefined {
  if (opacity === undefined || opacity >= 1) return undefined;
  const clamped = Math.max(0, Math.min(1, opacity));
  return Math.round((1 - clamped) * 100);
}

function fontFamilyToPptx(family?: 'display' | 'body' | 'mono'): string {
  if (family === 'mono') return 'JetBrains Mono';
  if (family === 'display') return 'Bricolage Grotesque';
  return 'IBM Plex Sans';
}

function isBoldWeight(weight?: string): boolean {
  return weight === 'bold' || weight === 'semibold';
}

export function sanitizeFileName(title: string): string {
  const cleaned = title
    .trim()
    .replace(/[<>:"/\\|?*\u0000-\u001F]+/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return cleaned.length > 0 ? cleaned.slice(0, 80) : 'presentation';
}

function addTextElement(slide: PptxGenJS.Slide, el: PptxTextElement): void {
  const transparency = opacityToTransparency(el.opacity);
  const fillOpt =
    el.backgroundColor && el.backgroundColor !== 'transparent'
      ? { color: toPptxColor(el.backgroundColor, 'FFFFFF'), transparency }
      : undefined;

  slide.addText(el.text, {
    x: pxToInchesX(el.x),
    y: pxToInchesY(el.y),
    w: Math.max(0.1, pxToInchesX(el.width)),
    h: Math.max(0.1, pxToInchesY(el.height)),
    fontSize: pxFontToPt(el.fontSize),
    fontFace: fontFamilyToPptx(el.fontFamily),
    color: toPptxColor(el.color, '0F172A'),
    bold: isBoldWeight(el.fontWeight),
    italic: el.fontStyle === 'italic',
    align: el.align ?? 'left',
    valign: el.verticalAlign ?? 'top',
    rotate: el.rotation ?? 0,
    fill: fillOpt,
    transparency,
    margin: 4,
    wrap: true,
  });
}

function addListElement(slide: PptxGenJS.Slide, el: PptxListElement): void {
  const items = el.items.length > 0 ? el.items : [''];
  const fontSizePt = pxFontToPt(el.fontSize);
  const color = toPptxColor(el.color, '0F172A');
  const transparency = opacityToTransparency(el.opacity);

  const textRuns: PptxGenJS.TextProps[] = items.map((item, idx) => ({
    text: item,
    options: {
      bullet: el.ordered ? { type: 'number' } : true,
      breakLine: idx < items.length - 1,
      fontSize: fontSizePt,
      fontFace: 'IBM Plex Sans',
      color,
      bold: isBoldWeight(el.fontWeight),
      italic: el.fontStyle === 'italic',
      paraSpaceAfter: 6,
    },
  }));

  slide.addText(textRuns, {
    x: pxToInchesX(el.x),
    y: pxToInchesY(el.y),
    w: Math.max(0.2, pxToInchesX(el.width)),
    h: Math.max(0.2, pxToInchesY(el.height)),
    align: el.align ?? 'left',
    valign: 'top',
    lineSpacingMultiple: el.lineHeight ? Math.max(1, Math.min(2.5, el.lineHeight * 0.85)) : 1.25,
    rotate: el.rotation ?? 0,
    transparency,
    margin: 4,
    wrap: true,
  });
}

function addShapeElement(slide: PptxGenJS.Slide, el: PptxShapeElement): void {
  const x = pxToInchesX(el.x);
  const y = pxToInchesY(el.y);
  const w = Math.max(0.02, pxToInchesX(el.width));
  const h = Math.max(0.02, pxToInchesY(el.height));
  const transparency = opacityToTransparency(el.opacity);

  const hasFill = Boolean(el.fill && el.fill !== 'transparent');
  const hasStroke = Boolean(el.stroke && el.stroke !== 'transparent' && el.strokeWidth > 0);

  if (el.shape === 'line') {
    const isVertical = el.height > el.width;
    slide.addShape('line', {
      x: isVertical ? x + w / 2 : x,
      y: isVertical ? y : y + h / 2,
      w: isVertical ? 0 : w,
      h: isVertical ? h : 0,
      line: {
        color: toPptxColor(hasStroke ? el.stroke : '#0F172A', '0F172A'),
        width: Math.max(0.5, el.strokeWidth * 0.75),
        transparency,
      },
      rotate: el.rotation ?? 0,
    });
    return;
  }

  let shapeName: PptxGenJS.ShapeType;
  switch (el.shape) {
    case 'rounded-rect':
      shapeName = 'roundRect' as PptxGenJS.ShapeType;
      break;
    case 'ellipse':
      shapeName = 'ellipse' as PptxGenJS.ShapeType;
      break;
    case 'triangle':
      shapeName = 'triangle' as PptxGenJS.ShapeType;
      break;
    case 'arrow':
      shapeName = 'rightArrow' as PptxGenJS.ShapeType;
      break;
    case 'accent-bar':
    case 'rect':
    default:
      shapeName = 'rect' as PptxGenJS.ShapeType;
      break;
  }

  const shapeOpts: PptxGenJS.ShapeProps = {
    x,
    y,
    w,
    h,
    fill: hasFill ? { color: toPptxColor(el.fill, 'EFF6FF'), transparency } : { type: 'none' },
    line: hasStroke
      ? {
          color: toPptxColor(el.stroke, 'CBD5E1'),
          width: Math.max(0.5, el.strokeWidth * 0.75),
          transparency,
        }
      : { type: 'none' },
    rotate: el.rotation ?? 0,
  };

  if (el.shape === 'rounded-rect') {
    const minSidePx = Math.max(1, Math.min(el.width, el.height));
    const radiusPx = el.borderRadius ?? 12;
    shapeOpts.rectRadius = Math.max(0, Math.min(0.5, radiusPx / minSidePx));
  }

  slide.addShape(shapeName, shapeOpts);

  if (el.text && el.text.trim().length > 0) {
    slide.addText(el.text, {
      x,
      y,
      w,
      h,
      fontSize: pxFontToPt(el.fontSize ?? 16),
      fontFace: 'IBM Plex Sans',
      color: toPptxColor(el.color, '0F172A'),
      bold: isBoldWeight(el.fontWeight),
      italic: el.fontStyle === 'italic',
      align: el.align ?? 'center',
      valign: 'middle',
      rotate: el.rotation ?? 0,
      transparency,
      margin: 4,
      wrap: true,
    });
  }
}

function addImageElement(slide: PptxGenJS.Slide, el: PptxImageElement): void {
  if (!el.src) return;
  const x = pxToInchesX(el.x);
  const y = pxToInchesY(el.y);
  const w = Math.max(0.1, pxToInchesX(el.width));
  const h = Math.max(0.1, pxToInchesY(el.height));
  const transparency = opacityToTransparency(el.opacity);

  const isDataUri = el.src.startsWith('data:');
  const sizing: { type: 'cover' | 'contain'; w: number; h: number } = {
    type: el.fit === 'contain' ? 'contain' : 'cover',
    w,
    h,
  };

  slide.addImage({
    ...(isDataUri ? { data: el.src } : { path: el.src }),
    x,
    y,
    w,
    h,
    altText: el.alt || 'Slide image',
    rotate: el.rotation ?? 0,
    transparency,
    sizing,
  });
}

export function buildPptxPresentation(
  slides: PptxSlideData[],
  title: string,
  themeId?: string,
): PptxGenJS {
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_16x9';
  pptx.title = title || 'Presentation';
  pptx.author = 'CollabStudio';
  pptx.company = 'CollabStudio';

  const defaultTheme = resolveTheme(themeId);

  for (const slideData of slides) {
    const slide = pptx.addSlide();
    const bgHex = toPptxColor(slideData.background ?? defaultTheme.background, 'FFFFFF');
    slide.background = { color: bgHex };

    const ordered = [...slideData.elements].sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0));
    for (const el of ordered) {
      if (el.type === 'text') {
        addTextElement(slide, el);
      } else if (el.type === 'list') {
        addListElement(slide, el);
      } else if (el.type === 'shape') {
        addShapeElement(slide, el);
      } else if (el.type === 'image') {
        addImageElement(slide, el);
      }
    }

    if (slideData.notes && slideData.notes.trim().length > 0) {
      slide.addNotes(slideData.notes);
    }
  }

  return pptx;
}

export async function exportPptxToBuffer(
  slides: PptxSlideData[],
  title: string,
  themeId?: string,
): Promise<Uint8Array> {
  const pptx = buildPptxPresentation(slides, title, themeId);
  const output = await pptx.write({ outputType: 'uint8array' });
  if (output instanceof Uint8Array) return output;
  if (output instanceof ArrayBuffer) return new Uint8Array(output);
  if (typeof Blob !== 'undefined' && output instanceof Blob) {
    return new Uint8Array(await output.arrayBuffer());
  }
  throw new Error('Unexpected PPTX binary output format');
}

export async function downloadPptx(
  slides: PptxSlideData[],
  title: string,
  themeId?: string,
): Promise<void> {
  const pptx = buildPptxPresentation(slides, title, themeId);
  const fileName = `${sanitizeFileName(title)}.pptx`;
  await pptx.writeFile({ fileName });
}

export interface DeckBackupJson {
  format: 'collabstudio-pptx-deck';
  version: 1;
  title: string;
  themeId?: string;
  slides: PptxSlideData[];
}

export function serializeDeckJson(
  slides: PptxSlideData[],
  title: string,
  themeId?: string,
): string {
  const payload: DeckBackupJson = {
    format: 'collabstudio-pptx-deck',
    version: 1,
    title,
    themeId,
    slides,
  };
  return JSON.stringify(payload, null, 2);
}

export function parseDeckJson(raw: string): { slides: PptxSlideData[]; themeId?: string } {
  const parsed = JSON.parse(raw) as unknown;
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Invalid deck JSON file.');
  }
  const obj = parsed as Partial<DeckBackupJson>;
  if (!Array.isArray(obj.slides) || obj.slides.length === 0) {
    throw new Error('Deck JSON must contain a non-empty slides array.');
  }
  const validSlides: PptxSlideData[] = obj.slides.map((s, idx) => {
    if (!s || typeof s !== 'object') {
      throw new Error(`Slide ${idx + 1} is malformed.`);
    }
    return {
      id: typeof s.id === 'string' && s.id ? s.id : `imported-${idx + 1}`,
      layout: s.layout ?? 'blank',
      title: typeof s.title === 'string' ? s.title : `Slide ${idx + 1}`,
      background: typeof s.background === 'string' ? s.background : '#FFFFFF',
      notes: typeof s.notes === 'string' ? s.notes : '',
      elements: Array.isArray(s.elements) ? s.elements : [],
    };
  });
  return {
    slides: validSlides,
    themeId: typeof obj.themeId === 'string' ? obj.themeId : undefined,
  };
}

export function downloadJsonBackup(slides: PptxSlideData[], title: string, themeId?: string): void {
  const json = serializeDeckJson(slides, title, themeId);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${sanitizeFileName(title)}.deck.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
