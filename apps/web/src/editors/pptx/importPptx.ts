import JSZip from 'jszip';
import * as Y from 'yjs';
import { encodeImages, type ImageJob } from '@/lib/image-encode';
import {
  createSlideFromLayout,
  isColorDark,
  makeId,
  SLIDE_HEIGHT,
  SLIDE_WIDTH,
  type PptxImageElement,
  type PptxShapeKind,
  type PptxSlideData,
  type PptxSlideElement,
} from './types';

/** Characters of image data kept in one deck, see `encodeImages`. */
const IMAGE_BUDGET = 1_300_000;
const EMU_PER_POINT = 12700;
const MIN_SHRINK = 0.7;

// --- XML helpers. Names are matched without prefix, because producers choose their own prefixes. ---

const kids = (el: Element | null | undefined, name?: string): Element[] =>
  el ? Array.from(el.children).filter((child) => !name || child.localName === name) : [];
const kid = (el: Element | null | undefined, ...path: string[]): Element | null =>
  path.reduce<Element | null>((cur, name) => kids(cur, name)[0] ?? null, el ?? null);
const all = (el: Element | Document | null | undefined, name: string): Element[] =>
  el ? Array.from(el.getElementsByTagNameNS('*', name)) : [];
const num = (el: Element | null | undefined, name: string, fallback = 0): number => {
  const raw = el?.getAttribute(name);
  const value = raw == null || raw === '' ? NaN : Number(raw);
  return Number.isFinite(value) ? value : fallback;
};
const isOn = (value: string | null | undefined) => value === '1' || value === 'true';
function relationId(el: Element | null, name: string): string | null {
  if (!el) return null;
  return (
    Array.from(el.attributes).find((a) => a.localName === name && a.name.includes(':'))?.value ??
    null
  );
}

// --- Package parts ---

interface Part {
  path: string;
  root: Element;
  rels: Map<string, { target: string; type: string }>;
}

function resolvePath(base: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1);
  const out = base.split('/').slice(0, -1);
  for (const piece of target.split('/')) {
    if (piece === '..') out.pop();
    else if (piece !== '.') out.push(piece);
  }
  return out.join('/');
}

class Package {
  private cache = new Map<string, Promise<Part | null>>();
  constructor(private zip: JSZip) {}

  private async xml(path: string): Promise<Element | null> {
    const text = await this.zip.file(path)?.async('string');
    if (!text) return null;
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    return doc.getElementsByTagName('parsererror').length > 0 ? null : doc.documentElement;
  }

  part(path: string): Promise<Part | null> {
    let pending = this.cache.get(path);
    if (!pending) {
      pending = (async () => {
        const root = await this.xml(path);
        if (!root) return null;
        const rels: Part['rels'] = new Map();
        const relsRoot = await this.xml(path.replace(/([^/]+)$/, '_rels/$1.rels'));
        for (const rel of kids(relsRoot, 'Relationship')) {
          if (rel.getAttribute('TargetMode') === 'External') continue;
          rels.set(rel.getAttribute('Id') ?? '', {
            target: resolvePath(path, rel.getAttribute('Target') ?? ''),
            type: (rel.getAttribute('Type') ?? '').split('/').pop() ?? '',
          });
        }
        return { path, root, rels };
      })();
      this.cache.set(path, pending);
    }
    return pending;
  }

  async related(part: Part | null, type: string): Promise<Part | null> {
    const rel = part && [...part.rels.values()].find((r) => r.type === type);
    return rel ? this.part(rel.target) : null;
  }

  bytes(path: string): Promise<Uint8Array> | undefined {
    return this.zip.file(path)?.async('uint8array');
  }
}

// --- Colors ---

interface Paint {
  color: string;
  opacity: number;
}

const PRESET_COLORS: Record<string, string> = {
  black: '000000',
  white: 'FFFFFF',
  red: 'FF0000',
  green: '008000',
  blue: '0000FF',
  yellow: 'FFFF00',
  gray: '808080',
  grey: '808080',
  orange: 'FFA500',
};

/** Lighten one color channel the way PowerPoint does, in linear light. */
function tint(value: number, share: number): number {
  return 255 * Math.pow(Math.pow(value / 255, 2.2) * share + 1 - share, 1 / 2.2);
}

class Palette {
  constructor(
    private theme: Element | null,
    private mapping: Element | null,
  ) {}

  /** Color of a `solidFill`-like element, or null when there is none. */
  paint(holder: Element | null | undefined, placeholder?: string): Paint | null {
    const node = kids(holder).find((el) => el.localName.endsWith('Clr'));
    if (!node) return null;
    const hex = this.base(node, placeholder);
    if (!hex) return null;
    let rgb = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
    let opacity = 1;
    const white = [255, 255, 255];
    const mix = (to: number[], share: number) =>
      (rgb = rgb.map((value, i) => value * (1 - share) + to[i] * share));
    for (const mod of kids(node)) {
      const share = num(mod, 'val', 100000) / 100000;
      if (mod.localName === 'alpha') opacity = share;
      else if (mod.localName === 'lumMod' || mod.localName === 'shade') mix([0, 0, 0], 1 - share);
      else if (mod.localName === 'lumOff') mix(white, share);
      else if (mod.localName === 'tint') rgb = rgb.map((value) => tint(value, share));
    }
    const toHex = (value: number) =>
      Math.max(0, Math.min(255, Math.round(value)))
        .toString(16)
        .padStart(2, '0');
    return { color: `#${rgb.map(toHex).join('')}`.toUpperCase(), opacity };
  }

  private base(node: Element, placeholder?: string): string | null {
    const value = node.getAttribute('val') ?? '';
    if (node.localName === 'srgbClr') return /^[0-9a-f]{6}$/i.test(value) ? value : null;
    if (node.localName === 'sysClr') {
      return node.getAttribute('lastClr') ?? (value === 'window' ? 'FFFFFF' : '000000');
    }
    if (node.localName === 'prstClr') return PRESET_COLORS[value] ?? '808080';
    if (node.localName !== 'schemeClr') return null;
    if (value === 'phClr') return placeholder?.slice(1) ?? null;
    return this.named(this.mapping?.getAttribute(value) ?? value);
  }

  accent(share = 1): Paint {
    const hex = this.named('accent1') ?? '4472C4';
    const rgb = [0, 2, 4].map((i) => Math.round(tint(parseInt(hex.slice(i, i + 2), 16), share)));
    return { color: `#${rgb.map((v) => v.toString(16).padStart(2, '0')).join('')}`, opacity: 1 };
  }

  private named(name: string): string | null {
    const entry = kid(this.theme, 'themeElements', 'clrScheme', name);
    return entry?.firstElementChild ? this.base(entry.firstElementChild) : null;
  }

  /** `undefined` when the element does not say anything about a fill. */
  fill(props: Element | null | undefined): Paint | null | undefined {
    for (const el of kids(props)) {
      if (el.localName === 'noFill') return null;
      if (el.localName === 'solidFill') return this.paint(el);
      if (el.localName === 'gradFill') return this.paint(kid(el, 'gsLst', 'gs'));
      if (el.localName === 'pattFill') return this.paint(kid(el, 'fgClr'));
    }
    return undefined;
  }
}

// --- Geometry ---

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Transform {
  scaleX: number;
  scaleY: number;
  x: number;
  y: number;
}

function readBox(xfrm: Element | null, t: Transform): Box | null {
  const off = kid(xfrm, 'off');
  const ext = kid(xfrm, 'ext');
  if (!off || !ext) return null;
  return {
    x: num(off, 'x') * t.scaleX + t.x,
    y: num(off, 'y') * t.scaleY + t.y,
    width: num(ext, 'cx') * t.scaleX,
    height: num(ext, 'cy') * t.scaleY,
  };
}

function groupTransform(xfrm: Element | null, t: Transform): Transform {
  const box = readBox(xfrm, t);
  const childOff = kid(xfrm, 'chOff');
  const childExt = kid(xfrm, 'chExt');
  if (!box || !childExt || !num(childExt, 'cx') || !num(childExt, 'cy')) return t;
  const scaleX = box.width / num(childExt, 'cx');
  const scaleY = box.height / num(childExt, 'cy');
  return {
    scaleX,
    scaleY,
    x: box.x - num(childOff, 'x') * scaleX,
    y: box.y - num(childOff, 'y') * scaleY,
  };
}

// --- Text ---

interface Paragraph {
  text: string;
  size: number;
  bold: boolean;
  italic: boolean;
  mono: boolean;
  color: string;
  align: 'left' | 'center' | 'right';
  list: 'bullet' | 'number' | null;
}

type Segment = Omit<Paragraph, 'text'> & { lines: string[] };

let measureContext: CanvasRenderingContext2D | null = null;

function countLines(text: string, size: number, bold: boolean, mono: boolean, width: number) {
  measureContext ??= document.createElement('canvas').getContext('2d');
  const ctx = measureContext;
  if (!ctx) return 1;
  ctx.font = `${bold ? 700 : 400} ${size}px ${mono ? '"JetBrains Mono"' : '"IBM Plex Sans"'}, sans-serif`;
  let count = 0;
  for (const line of text.split('\n')) {
    let used = 0;
    count += 1;
    for (const word of line.split(/(?<=\s)/)) {
      const length = ctx.measureText(word.trimEnd()).width;
      if (used > 0 && used + length > width) {
        count += 1;
        used = 0;
      }
      if (length > width) count += Math.floor(length / width);
      used += ctx.measureText(word).width;
    }
  }
  return count;
}

const lineHeight = (size: number) => (size >= 32 ? 1.16 : 1.38);

/** Height the editor needs for a segment; `tight` uses PowerPoint's own line spacing instead. */
function segmentHeight(seg: Segment, scale: number, width: number, tight: boolean): number {
  const size = Math.max(6, seg.size * scale);
  const inner = Math.max(10, width - 8 - (seg.list ? size * 1.35 : 0));
  const lines = seg.lines.reduce(
    (sum, text) => sum + countLines(text, size, seg.bold, seg.mono, inner),
    0,
  );
  if (tight) return lines * size * 1.2;
  return seg.list
    ? lines * size * 1.3 + seg.lines.length * 6 + 4
    : lines * size * lineHeight(size) + 4;
}

const heightOf = (segments: Segment[], scale: number, width: number, tight: boolean) =>
  segments.reduce((sum, seg) => sum + segmentHeight(seg, scale, width, tight), 0);

function toSegments(paragraphs: Paragraph[]): Segment[] {
  const segments: Segment[] = [];
  for (const { text, ...style } of paragraphs) {
    const last = segments[segments.length - 1];
    const keys = ['size', 'bold', 'italic', 'mono', 'color', 'align', 'list'] as const;
    if (last && (keys.every((key) => last[key] === style[key]) || (!text.trim() && !last.list))) {
      last.lines.push(text);
    } else if (text.trim() || !style.list) {
      segments.push({ ...style, lines: [text] });
    }
  }
  return segments.filter((seg) => seg.lines.some((line) => line.trim()));
}

// --- Slides ---

interface PendingImage {
  element: PptxImageElement;
  path: string;
  crop?: ImageJob['crop'];
}

interface Scope {
  part: Part;
  palette: Palette;
  /** Placeholder shapes that this part inherits from, nearest first. */
  parents: Element[];
  textStyles: Element | null;
  slideNumber: number;
  isSlide: boolean;
}

const placeholderOf = (shape: Element): Element | null =>
  kid(shape, 'nvSpPr', 'nvPr', 'ph') ?? kid(shape, 'nvPicPr', 'nvPr', 'ph');

function shapeTree(part: Part | null): Element | null {
  return kid(part?.root, 'cSld', 'spTree');
}

/** Ids of the built-in "No Style" table styles, without and with grid lines. */
const PLAIN_TABLE_STYLES = [
  '{2D5ABB26-0587-4C30-8999-92F81FD0307C}',
  '{5940675A-B579-460E-94D1-54222C63F5DA}',
];

const TITLE_TYPES = ['title', 'ctrTitle'];

function samePlaceholder(ph: Element, other: Element): boolean {
  const type = ph.getAttribute('type') ?? 'body';
  const otherType = other.getAttribute('type') ?? 'body';
  if (TITLE_TYPES.includes(type)) return TITLE_TYPES.includes(otherType);
  const idx = ph.getAttribute('idx');
  if (idx && idx === other.getAttribute('idx')) return true;
  return type === otherType || (['subTitle', 'obj'].includes(type) && otherType === 'body');
}

class SlideReader {
  elements: PptxSlideElement[] = [];
  title = '';

  constructor(
    private pkg: Package,
    private stage: Transform,
    private pxPerPoint: number,
    private defaults: Element | null,
    private tableStyles: Element | null,
    private images: PendingImage[],
  ) {}

  private add(element: Record<string, unknown> & Box & { type: string }): void {
    if (!(element.width > 0 || element.height > 0)) return;
    const round = (value: number) => Math.round(value * 10) / 10;
    this.elements.push({
      ...element,
      id: makeId('el'),
      x: round(element.x),
      y: round(element.y),
      width: round(Math.max(1, element.width)),
      height: round(Math.max(1, element.height)),
      zIndex: this.elements.length + 1,
    } as unknown as PptxSlideElement);
  }

  private addImage(box: Box, path: string, alt: string, crop?: ImageJob['crop'], rotation = 0) {
    this.add({ type: 'image', ...box, src: '', alt, fit: 'contain', rotation });
    const element = this.elements[this.elements.length - 1] as PptxImageElement;
    this.images.push({ element, path, crop });
  }

  background(scopes: Scope[], content: Box): string {
    for (const scope of scopes) {
      const bg = kid(scope.part.root, 'cSld', 'bg');
      if (!bg) continue;
      const props = kid(bg, 'bgPr');
      const path = this.blipPath(kid(props, 'blipFill'), scope);
      if (path) {
        this.addImage(content, path, 'Background');
        return '#FFFFFF';
      }
      const paint = props ? scope.palette.fill(props) : scope.palette.paint(kid(bg, 'bgRef'));
      if (paint) return paint.color;
    }
    return '#FFFFFF';
  }

  private blipPath(blipFill: Element | null, scope: Scope): string | null {
    const id = relationId(kid(blipFill, 'blip'), 'embed');
    return (id && scope.part.rels.get(id)?.target) || null;
  }

  async walk(tree: Element | null, scope: Scope, t: Transform = this.stage): Promise<void> {
    for (const node of kids(tree)) {
      if (isOn(kid(kids(node)[0], 'cNvPr')?.getAttribute('hidden'))) continue;
      switch (node.localName) {
        case 'sp':
          this.shape(node, scope, t);
          break;
        case 'cxnSp':
          this.line(node, scope, t);
          break;
        case 'pic':
          this.picture(node, scope, t);
          break;
        case 'grpSp':
          await this.walk(node, scope, groupTransform(kid(node, 'grpSpPr', 'xfrm'), t));
          break;
        case 'graphicFrame':
          await this.frame(node, scope, t);
          break;
        case 'AlternateContent':
          await this.walk(kid(node, 'Fallback') ?? kid(node, 'Choice'), scope, t);
          break;
      }
    }
  }

  private picture(node: Element, scope: Scope, t: Transform): void {
    const xfrm = kid(node, 'spPr', 'xfrm');
    const box = readBox(xfrm, t);
    const path = this.blipPath(kid(node, 'blipFill'), scope);
    if (!box || !path) return;
    const rect = kid(node, 'blipFill', 'srcRect');
    const cut = (side: string) => Math.max(0, num(rect, side) / 100000);
    const crop = { left: cut('l'), top: cut('t'), right: cut('r'), bottom: cut('b') };
    const isCropped = Object.values(crop).some((value) => value > 0);
    const alt = kid(node, 'nvPicPr', 'cNvPr')?.getAttribute('descr') || 'Slide image';
    this.addImage(box, path, alt, isCropped ? crop : undefined, num(xfrm, 'rot') / 60000);
  }

  private stroke(props: Element | null, style: Element | null, scope: Scope) {
    const ln = kid(props, 'ln');
    const explicit = scope.palette.fill(ln);
    const ref = kid(style, 'lnRef');
    const inherited = ref && num(ref, 'idx') > 0 ? scope.palette.paint(ref) : null;
    const paint = explicit === undefined ? inherited : explicit;
    const width = Math.max(
      0.75,
      (num(ln, 'w', 9525) / EMU_PER_POINT) * this.pxPerPoint,
    );
    return paint ? { color: paint.color, width } : null;
  }

  private line(node: Element, scope: Scope, t: Transform): void {
    const props = kid(node, 'spPr');
    const xfrm = kid(props, 'xfrm');
    const box = readBox(xfrm, t);
    if (!box) return;
    const stroke = this.stroke(props, kid(node, 'style'), scope);
    if (!stroke) return;
    const flipX = isOn(xfrm?.getAttribute('flipH'));
    const flipY = isOn(xfrm?.getAttribute('flipV'));
    const centerX = box.x + box.width / 2;
    const centerY = box.y + box.height / 2;
    const dx = box.width * (flipX ? -1 : 1);
    const dy = box.height * (flipY ? -1 : 1);
    const length = Math.hypot(dx, dy);
    const angle = (Math.atan2(dy, dx) * 180) / Math.PI + num(xfrm, 'rot') / 60000;
    const thick = Math.max(2, stroke.width);
    this.add({
      type: 'shape',
      shape: 'line',
      x: centerX - length / 2,
      y: centerY - thick / 2,
      width: length,
      height: thick,
      rotation: Math.round(angle * 10) / 10,
      fill: 'transparent',
      stroke: stroke.color,
      strokeWidth: stroke.width,
    });
    for (const [name, side] of [
      ['headEnd', -1],
      ['tailEnd', 1],
    ] as const) {
      const type = kid(props, 'ln', name)?.getAttribute('type');
      if (!type || type === 'none') continue;
      const size = 6 + stroke.width * 1.5;
      const radians = (angle * Math.PI) / 180;
      const reach = (length / 2 - size / 2) * side;
      this.add({
        type: 'shape',
        shape: 'triangle',
        x: centerX + Math.cos(radians) * reach - size / 2,
        y: centerY + Math.sin(radians) * reach - size / 2,
        width: size,
        height: size,
        rotation: Math.round((angle + 90 * side) * 10) / 10,
        fill: stroke.color,
        stroke: 'transparent',
        strokeWidth: 0,
      });
    }
  }

  private shape(node: Element, scope: Scope, t: Transform): void {
    const ph = placeholderOf(node);
    // Placeholders on layouts only hold sample text
    if (ph && !scope.isSlide) return;
    const parents = ph
      ? scope.parents.filter((parent) => samePlaceholder(ph, placeholderOf(parent)!))
      : [];
    const props = kid(node, 'spPr');
    const geometry = kid(props, 'prstGeom')?.getAttribute('prst') ?? 'rect';
    if (geometry === 'line' || geometry.endsWith('Connector1')) {
      this.line(node, scope, t);
      return;
    }
    const xfrm =
      kid(props, 'xfrm') ?? parents.map((p) => kid(p, 'spPr', 'xfrm')).find(Boolean) ?? null;
    const box = readBox(xfrm, t);
    if (!box) return;

    const paragraphs = this.paragraphs(kid(node, 'txBody'), node, parents, scope);
    const text = paragraphs.map((p) => p.text).join('\n').trim();
    const type = ph?.getAttribute('type') ?? '';
    if (TITLE_TYPES.includes(type) && !this.title) this.title = text.replace(/\s+/g, ' ');

    const style = kid(node, 'style');
    const fills = [props, ...parents.map((p) => kid(p, 'spPr'))].map((p) => scope.palette.fill(p));
    let fill = fills.find((value) => value !== undefined);
    const ref = kid(style, 'fillRef');
    if (fill === undefined && ref && num(ref, 'idx') > 0) fill = scope.palette.paint(ref);
    const stroke = this.stroke(props, style, scope);
    const rotation = num(xfrm, 'rot') / 60000;

    const picture = this.blipPath(kid(props, 'blipFill'), scope);
    if (picture) this.addImage(box, picture, 'Slide image', undefined, rotation);
    if (fill || stroke) {
      const kinds: Record<string, PptxShapeKind> = {
        ellipse: 'ellipse',
        triangle: 'triangle',
        rightArrow: 'arrow',
      };
      const kind = kinds[geometry] ?? (/round/i.test(geometry) ? 'rounded-rect' : 'rect');
      this.add({
        type: 'shape',
        shape: kind,
        ...box,
        rotation,
        fill: fill?.color ?? 'transparent',
        opacity: fill && !stroke ? fill.opacity : 1,
        stroke: stroke?.color ?? 'transparent',
        strokeWidth: stroke?.width ?? 0,
        ...(kind === 'rounded-rect'
          ? { borderRadius: Math.round(Math.min(box.width, box.height) * 0.1667) }
          : {}),
      });
    }
    if (!text) return;

    const bodies = [node, ...parents].map((el) => kid(el, 'txBody', 'bodyPr'));
    const attr = (name: string) =>
      bodies.map((el) => el?.getAttribute(name)).find((value) => value != null);
    const inset = (name: string, fallback: number) =>
      (Number(attr(name) ?? fallback) / EMU_PER_POINT) * this.pxPerPoint;
    const shrink = num(kid(bodies[0], 'normAutofit'), 'fontScale', 100000) / 100000;
    for (const p of paragraphs) p.size *= shrink;
    const left = inset('lIns', 91440);
    const top = inset('tIns', 45720);
    this.text(
      toSegments(paragraphs),
      {
        x: box.x + left,
        y: box.y + top,
        width: box.width - left - inset('rIns', 91440),
        height: box.height - top - inset('bIns', 45720),
      },
      attr('anchor') ?? 't',
      { rotation, wrap: attr('wrap') !== 'none' },
    );
  }

  /** Lay out text inside `area`, shrinking it when the editor's font needs more room. */
  private text(
    segments: Segment[],
    area: Box,
    anchor: string,
    { rotation = 0, wrap = true, scale: fixedScale = 0 } = {},
  ): void {
    if (segments.length === 0) return;
    // The editor pads text by 4 px at the sides and 2 px at the top
    let { x, width } = { x: area.x - 4, width: Math.max(12, area.width + 8) };
    if (!wrap) {
      const extra = Math.max(0, SLIDE_WIDTH - width);
      const { align } = segments[0];
      x -= align === 'center' ? extra / 2 : align === 'right' ? extra : 0;
      width += extra;
    }
    let scale = fixedScale || 1;
    while (
      !fixedScale &&
      scale > MIN_SHRINK &&
      heightOf(segments, scale, width, true) > area.height * 1.04
    ) {
      scale -= 0.05;
    }
    const heights = segments.map((seg) => segmentHeight(seg, scale, width, false));
    const total = heights.reduce((sum, value) => sum + value, 0);
    const free = area.height + 4 - total;
    let y = area.y - 2 + (anchor === 'ctr' ? free / 2 : anchor === 'b' ? free : 0);
    segments.forEach((seg, i) => {
      const shared = {
        x,
        y,
        width,
        height: heights[i],
        rotation: segments.length === 1 ? rotation : 0,
        fontSize: Math.max(6, Math.round(seg.size * scale * 10) / 10),
        fontWeight: seg.bold ? 'bold' : 'normal',
        fontStyle: seg.italic ? 'italic' : 'normal',
        color: seg.color,
        align: seg.align,
      };
      if (seg.list) {
        this.add({
          ...shared,
          type: 'list',
          items: seg.lines.filter((line) => line.trim()),
          ordered: seg.list === 'number',
          lineHeight: 1.3,
        });
      } else {
        this.add({
          ...shared,
          type: 'text',
          text: seg.lines.join('\n').trimEnd(),
          fontFamily: seg.mono ? 'mono' : 'body',
          verticalAlign: 'top',
        });
      }
      y += heights[i];
    });
  }

  private paragraphs(
    body: Element | null,
    shape: Element | null,
    parents: Element[],
    scope: Scope,
    fallback: { color?: string; bold?: boolean } = {},
  ): Paragraph[] {
    const type = shape ? (placeholderOf(shape)?.getAttribute('type') ?? '') : '';
    const isPlaceholder = Boolean(shape && placeholderOf(shape));
    const isSmall = ['sldNum', 'dt', 'ftr'].includes(type);
    const styleName = TITLE_TYPES.includes(type)
      ? 'titleStyle'
      : isPlaceholder && !isSmall
        ? 'bodyStyle'
        : 'otherStyle';
    const listStyles = [
      kid(body, 'lstStyle'),
      ...parents.map((p) => kid(p, 'txBody', 'lstStyle')),
      kid(scope.textStyles, styleName),
      this.defaults,
    ];
    const fontRef = scope.palette.paint(kid(shape, 'style', 'fontRef'));

    return kids(body, 'p').map((p) => {
      const own = kid(p, 'pPr');
      const level = num(own, 'lvl') + 1;
      const levels = [own, ...listStyles.map((s) => kid(s, `lvl${level}pPr`))];
      const first = <T>(sources: (Element | null)[], read: (el: Element) => T | null | undefined) => {
        for (const el of sources) {
          const value = el ? read(el) : null;
          if (value != null) return value;
        }
        return null;
      };

      let text = '';
      const weights = new Map<Element | null, number>();
      for (const run of kids(p)) {
        if (run.localName === 'br') text += '\n';
        if (run.localName !== 'r' && run.localName !== 'fld') continue;
        const isNumber = run.getAttribute('type') === 'slidenum';
        const value = isNumber ? String(scope.slideNumber) : (kid(run, 't')?.textContent ?? '');
        text += value;
        const props = kid(run, 'rPr');
        const key =
          [...weights.keys()].find((el) => el && props && el.isEqualNode(props)) ?? props;
        weights.set(key, (weights.get(key) ?? 0) + value.length);
      }
      // One element has one style, so use the style of most of the characters
      const main = [...weights].sort((a, b) => b[1] - a[1])[0]?.[0] ?? kid(p, 'endParaRPr');
      const shapeLevel = listStyles.slice(0, -2).map((s) => kid(s, `lvl${level}pPr`, 'defRPr'));
      const baseLevel = listStyles.slice(-2).map((s) => kid(s, `lvl${level}pPr`, 'defRPr'));
      const runs = [main, kid(own, 'defRPr'), ...shapeLevel, ...baseLevel];
      const color = (el: Element) => scope.palette.fill(el)?.color;
      const bullet = first(levels, (el) => {
        const mark = kids(el).find((k) => ['buNone', 'buChar', 'buAutoNum'].includes(k.localName));
        return mark?.localName;
      });
      const align = first(levels, (el) => el.getAttribute('algn'));
      const face = first(runs, (el) => kid(el, 'latin')?.getAttribute('typeface')) ?? '';
      const size = first(runs, (el) => num(el, 'sz') || null) ?? 1800;
      return {
        text: text.replace(/\t/g, '    ').replace(/\v/g, '\n'),
        size: (size / 100) * this.pxPerPoint,
        bold: isOn(first(runs, (el) => el.getAttribute('b')) ?? (fallback.bold ? '1' : '0')),
        italic: isOn(first(runs, (el) => el.getAttribute('i'))),
        mono: /mono|courier|consol|menlo/i.test(face),
        color:
          first(runs.slice(0, 2 + shapeLevel.length), color) ??
          fallback.color ??
          fontRef?.color ??
          first(baseLevel, color) ??
          '#000000',
        align: align === 'ctr' ? 'center' : align === 'r' ? 'right' : 'left',
        list: bullet === 'buChar' ? 'bullet' : bullet === 'buAutoNum' ? 'number' : null,
      };
    });
  }

  private async frame(node: Element, scope: Scope, t: Transform): Promise<void> {
    const box = readBox(kid(node, 'xfrm'), t);
    const data = kid(node, 'graphic', 'graphicData');
    if (!box || !data) return;
    const table = kid(data, 'tbl');
    if (table) {
      this.table(table, box, scope, t);
      return;
    }
    const chartId = relationId(kid(data, 'chart'), 'id');
    const chart = chartId ? await this.pkg.part(scope.part.rels.get(chartId)?.target ?? '') : null;
    if (chart) {
      this.chart(chart.root, box);
      return;
    }
    const diagramId = relationId(kid(data, 'relIds'), 'dm');
    const model = diagramId
      ? await this.pkg.part(scope.part.rels.get(diagramId)?.target ?? '')
      : null;
    const drawingId = all(model?.root, 'dataModelExt')[0]?.getAttribute('relId') ?? '';
    const drawing = await this.pkg.part(scope.part.rels.get(drawingId)?.target ?? '');
    if (drawing) {
      const inner = { ...t, x: box.x, y: box.y };
      await this.walk(kid(drawing.root, 'spTree'), { ...scope, part: drawing }, inner);
    }
  }

  private table(table: Element, box: Box, scope: Scope, t: Transform): void {
    const props = kid(table, 'tblPr');
    const styleId = kid(props, 'tableStyleId')?.textContent ?? '';
    const style = kids(this.tableStyles, 'tblStyle').find(
      (el) => el.getAttribute('styleId') === styleId,
    );
    // PowerPoint leaves out the definition of its built-in default style
    const isDefaultStyle = !style && Boolean(styleId) && !PLAIN_TABLE_STYLES.includes(styleId);
    const widths = kids(kid(table, 'tblGrid'), 'gridCol').map((c) => num(c, 'w') * t.scaleX);
    const px = (emu: number) => (emu / EMU_PER_POINT) * this.pxPerPoint;

    const rows = kids(table, 'tr').map((row, r) => {
      let column = 0;
      const cells = kids(row, 'tc').flatMap((cell) => {
        const start = column++;
        if (isOn(cell.getAttribute('hMerge')) || isOn(cell.getAttribute('vMerge'))) return [];
        const region =
          r === 0 && isOn(props?.getAttribute('firstRow'))
            ? 'firstRow'
            : isOn(props?.getAttribute('bandRow')) && r % 2 === 1
              ? 'band1H'
              : 'wholeTbl';
        const regionStyle = kid(style, region) ?? kid(style, 'wholeTbl');
        const textStyle = kid(regionStyle, 'tcTxStyle');
        const cellProps = kid(cell, 'tcPr');
        const fill =
          scope.palette.fill(cellProps) ??
          scope.palette.fill(kid(regionStyle, 'tcStyle', 'fill')) ??
          scope.palette.fill(kid(style, 'wholeTbl', 'tcStyle', 'fill')) ??
          (isDefaultStyle
            ? scope.palette.accent({ firstRow: 1, band1H: 0.4, wholeTbl: 0.2 }[region])
            : undefined);
        const isDefaultHeader = isDefaultStyle && region === 'firstRow';
        const borders = ['lnB', 'lnT', 'lnR', 'lnL'].map((name) => kid(cellProps, name));
        const border = borders.map((ln) => scope.palette.fill(ln)).find(Boolean);
        const hidden = borders.every((ln) => ln && scope.palette.fill(ln) === null);
        const segments = toSegments(
          this.paragraphs(kid(cell, 'txBody'), null, [], scope, {
            color: isDefaultHeader ? '#FFFFFF' : scope.palette.paint(textStyle)?.color,
            bold: isDefaultHeader || textStyle?.getAttribute('b') === 'on',
          }),
        );
        const width = widths
          .slice(start, start + num(cell, 'gridSpan', 1))
          .reduce((sum, value) => sum + value, 0);
        const marX = px(num(cellProps, 'marL', 91440));
        const inner = width - marX - px(num(cellProps, 'marR', 91440));
        return [
          {
            x: box.x + widths.slice(0, start).reduce((sum, value) => sum + value, 0),
            width,
            inner,
            marX,
            marY: px(num(cellProps, 'marT', 45720)),
            rowSpan: num(cell, 'rowSpan', 1),
            anchor: cellProps?.getAttribute('anchor') ?? 't',
            fill,
            border: hidden ? 'transparent' : (border?.color ?? '#CBD5E1'),
            segments,
          },
        ];
      });
      return { height: num(row, 'h') * t.scaleY, cells };
    });

    // Files store the smallest row height; the real one depends on the text
    const heights = (scale: number) =>
      rows.map((row) =>
        Math.max(
          row.height,
          ...row.cells
            .filter((cell) => cell.rowSpan === 1)
            .map((cell) => heightOf(cell.segments, scale, cell.inner + 8, false) + cell.marY * 2 - 4),
        ),
      );
    const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
    const limit = Math.max(sum(rows.map((row) => row.height)) * 1.02, box.height);
    let scale = 1;
    while (scale > MIN_SHRINK && sum(heights(scale)) > limit) scale -= 0.05;
    const final = heights(scale);

    let y = box.y;
    rows.forEach((row, r) => {
      for (const cell of row.cells) {
        const height = sum(final.slice(r, r + cell.rowSpan));
        this.add({
          type: 'shape',
          shape: 'rect',
          x: cell.x,
          y,
          width: cell.width,
          height,
          fill: cell.fill?.color ?? 'transparent',
          stroke: cell.border,
          strokeWidth: cell.border === 'transparent' ? 0 : 0.75,
        });
        const area = {
          x: cell.x + cell.marX,
          y: y + cell.marY,
          width: cell.inner,
          height: height - cell.marY * 2,
        };
        this.text(cell.segments, area, cell.anchor, { scale });
      }
      y += final[r];
    });
  }

  /** Charts become a table of their values, which stays editable. */
  private chart(root: Element, box: Box): void {
    const values = (holder: Element | null) =>
      all(holder, 'pt').map((pt) => kid(pt, 'v')?.textContent ?? '');
    const series = all(root, 'ser').slice(0, 6);
    if (series.length === 0) return;
    const labels = values(kid(series[0], 'cat') ?? kid(series[0], 'xVal'));
    const columns = series.map((ser) => values(kid(ser, 'val') ?? kid(ser, 'yVal')));
    const rowCount = Math.min(12, Math.max(...columns.map((column) => column.length)));
    const tidy = (value = '') =>
      value !== '' && Number.isFinite(Number(value))
        ? String(Math.round(Number(value) * 100) / 100)
        : value;
    const grid = [
      ['', ...series.map((ser, i) => values(kid(ser, 'tx'))[0] ?? `Series ${i + 1}`)],
      ...Array.from({ length: rowCount }, (_, r) => [
        labels[r] ?? String(r + 1),
        ...columns.map((column) => tidy(column[r])),
      ]),
    ];
    const width = box.width / grid[0].length;
    const height = Math.min(36, box.height / grid.length);
    grid.forEach((row, r) =>
      row.forEach((text, c) =>
        this.add({
          type: 'shape',
          shape: 'rect',
          x: box.x + c * width,
          y: box.y + r * height,
          width,
          height,
          fill: r === 0 ? '#E2E8F0' : '#FFFFFF',
          stroke: '#94A3B8',
          strokeWidth: 0.75,
          text,
          color: '#0F172A',
          fontSize: Math.max(8, Math.min(14, height * 0.45)),
          fontWeight: r === 0 || c === 0 ? 'bold' : 'normal',
          align: 'center',
        }),
      ),
    );
  }
}

async function readNotes(pkg: Package, slide: Part): Promise<string> {
  const notes = await pkg.related(slide, 'notesSlide');
  const body = kids(shapeTree(notes), 'sp').find(
    (sp) => placeholderOf(sp)?.getAttribute('type') === 'body',
  );
  return kids(kid(body, 'txBody'), 'p')
    .map((p) => all(p, 't').map((el) => el.textContent ?? '').join(''))
    .join('\n')
    .trim();
}

const IMAGE_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  bmp: 'image/bmp',
  webp: 'image/webp',
};

async function loadImages(pkg: Package, pending: PendingImage[]): Promise<void> {
  const groups = new Map<string, PendingImage[]>();
  for (const image of pending) {
    const { width, height } = image.element;
    const key = JSON.stringify([image.path, Math.round(width), Math.round(height), image.crop]);
    groups.set(key, [...(groups.get(key) ?? []), image]);
  }
  const jobs: ImageJob[] = [];
  const targets: PendingImage[][] = [];
  for (const group of groups.values()) {
    const { path, crop, element } = group[0];
    const mime = IMAGE_TYPES[path.split('.').pop()?.toLowerCase() ?? ''];
    const bytes = mime ? await pkg.bytes(path) : undefined;
    if (!bytes) continue;
    const { width, height } = element;
    jobs.push({ bytes, mime, width, height, crop, uses: group.length });
    targets.push(group);
  }
  const sources = await encodeImages(jobs, IMAGE_BUDGET);
  targets.forEach((group, i) => group.forEach(({ element }) => (element.src = sources[i] ?? '')));
}

/** Read the slides of a PowerPoint file as editable elements. */
export async function readPptx(data: ArrayBuffer): Promise<PptxSlideData[]> {
  const pkg = new Package(await JSZip.loadAsync(data));
  const root = await pkg.part('_rels/.rels');
  const main = kids(root?.root, 'Relationship').find((rel) =>
    rel.getAttribute('Type')?.endsWith('/officeDocument'),
  );
  const presentation = await pkg.part(
    resolvePath('', main?.getAttribute('Target') ?? 'ppt/presentation.xml'),
  );
  if (!presentation) throw new Error('Not a PowerPoint file');
  await Promise.all(
    ['400', '700'].map((weight) => document.fonts.load(`${weight} 16px "IBM Plex Sans"`)),
  ).catch(() => {});

  // The stage is 16:9. Other formats are centered on it.
  const size = kid(presentation.root, 'sldSz');
  const pageWidth = num(size, 'cx', 12192000);
  const pageHeight = num(size, 'cy', 6858000);
  const scale = Math.min(SLIDE_WIDTH / pageWidth, SLIDE_HEIGHT / pageHeight);
  const stage: Transform = {
    scaleX: scale,
    scaleY: scale,
    x: (SLIDE_WIDTH - pageWidth * scale) / 2,
    y: (SLIDE_HEIGHT - pageHeight * scale) / 2,
  };
  const content: Box = {
    x: stage.x,
    y: stage.y,
    width: pageWidth * scale,
    height: pageHeight * scale,
  };
  const tableStyles = (await pkg.related(presentation, 'tableStyles'))?.root ?? null;
  const defaults = kid(presentation.root, 'defaultTextStyle');

  const slides: PptxSlideData[] = [];
  const images: PendingImage[] = [];
  for (const entry of kids(kid(presentation.root, 'sldIdLst'), 'sldId')) {
    const path = presentation.rels.get(relationId(entry, 'id') ?? '')?.target;
    const slide = path ? await pkg.part(path) : null;
    if (!slide) continue;
    const layout = await pkg.related(slide, 'slideLayout');
    const master = await pkg.related(layout, 'slideMaster');
    const theme = await pkg.related(master, 'theme');
    const override = (part: Part | null) => kid(part?.root, 'clrMapOvr', 'overrideClrMapping');
    const masterMap = kid(master?.root, 'clrMap');
    const placeholders = [layout, master].flatMap((part) =>
      kids(shapeTree(part), 'sp').filter((sp) => placeholderOf(sp)),
    );
    const scopeOf = (part: Part, mapping: Element | null): Scope => ({
      part,
      palette: new Palette(theme?.root ?? null, mapping),
      parents: placeholders,
      textStyles: kid(master?.root, 'txStyles'),
      slideNumber: slides.length + 1,
      isSlide: part === slide,
    });
    const layoutMap = override(layout) ?? masterMap;
    const slideScope = scopeOf(slide, override(slide) ?? layoutMap);
    const layoutScope = layout && scopeOf(layout, layoutMap);
    const masterScope = master && scopeOf(master, masterMap);

    const reader = new SlideReader(
      pkg,
      stage,
      EMU_PER_POINT * scale,
      defaults,
      tableStyles,
      images,
    );
    const scopes = [slideScope, layoutScope, masterScope].filter((s): s is Scope => Boolean(s));
    const background = reader.background(scopes, content);
    const showsParent = (part: Part | null) => part?.root.getAttribute('showMasterSp') !== '0';
    if (showsParent(slide)) {
      if (masterScope && showsParent(layout)) await reader.walk(shapeTree(master), masterScope);
      if (layoutScope) await reader.walk(shapeTree(layout), layoutScope);
    }
    await reader.walk(shapeTree(slide), slideScope);

    slides.push({
      id: makeId('slide'),
      layout: 'blank',
      title: reader.title || `Slide ${slides.length + 1}`,
      background,
      notes: await readNotes(pkg, slide),
      elements: reader.elements,
    });
  }
  if (slides.length === 0) throw new Error('The file has no slides');
  await loadImages(pkg, images);
  for (const slide of slides) {
    slide.elements = slide.elements.filter((el) => el.type !== 'image' || el.src);
  }
  return slides;
}

function deckState(slides: PptxSlideData[]): Uint8Array {
  const ydoc = new Y.Doc();
  ydoc.transact(() => {
    const meta = ydoc.getMap<unknown>('meta');
    meta.set('themeId', isColorDark(slides[0].background) ? 'deep-navy' : 'studio');
    meta.set('aspectRatio', '16:9');
    meta.set('version', 1);
    ydoc.getArray<PptxSlideData>('slides').insert(0, slides);
  });
  return Y.encodeStateAsUpdate(ydoc);
}

/** Convert a PowerPoint file to the Yjs state of a presentation. */
export async function pptxToYjsState(file: File): Promise<Uint8Array> {
  return deckState(await readPptx(await file.arrayBuffer()));
}

/** One slide with a message, for presentations that cannot be converted. */
export function noticeDeck(title: string, message: string): Uint8Array {
  const slide = createSlideFromLayout('title', 'studio');
  const texts = slide.elements.filter((el) => el.type === 'text');
  if (texts[0]) texts[0].text = title;
  if (texts[1]) texts[1].text = message;
  return deckState([{ ...slide, title }]);
}
