import type { WbElement, WbPoint } from '@collabstudio/shared';

export interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

function perpendicularDistance(pt: WbPoint, lineStart: WbPoint, lineEnd: WbPoint): number {
  const dx = lineEnd.x - lineStart.x;
  const dy = lineEnd.y - lineStart.y;
  const lengthSq = dx * dx + dy * dy;
  if (lengthSq === 0) {
    return Math.hypot(pt.x - lineStart.x, pt.y - lineStart.y);
  }
  const t = Math.max(0, Math.min(1, ((pt.x - lineStart.x) * dx + (pt.y - lineStart.y) * dy) / lengthSq));
  return Math.hypot(pt.x - (lineStart.x + t * dx), pt.y - (lineStart.y + t * dy));
}

/**
 * Ramer-Douglas-Peucker simplification for crisp freehand strokes with minimal Yjs payload size.
 */
export function simplifyPoints(points: WbPoint[], tolerance = 1.6): WbPoint[] {
  if (points.length <= 2) return points;

  let maxDist = 0;
  let index = 0;
  const first = points[0];
  const last = points[points.length - 1];

  for (let i = 1; i < points.length - 1; i++) {
    const dist = perpendicularDistance(points[i], first, last);
    if (dist > maxDist) {
      maxDist = dist;
      index = i;
    }
  }

  if (maxDist > tolerance) {
    const left = simplifyPoints(points.slice(0, index + 1), tolerance);
    const right = simplifyPoints(points.slice(index), tolerance);
    return left.slice(0, -1).concat(right);
  }

  return [first, last];
}

/**
 * Converts a polyline into a smooth quadratic Bezier SVG path string.
 */
export function pointsToSmoothSvgPath(points: WbPoint[]): string {
  if (points.length === 0) return '';
  if (points.length === 1) {
    const p = points[0];
    return `M ${p.x.toFixed(1)} ${p.y.toFixed(1)} L ${(p.x + 0.1).toFixed(1)} ${p.y.toFixed(1)}`;
  }
  if (points.length === 2) {
    return `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)} L ${points[1].x.toFixed(1)} ${points[1].y.toFixed(1)}`;
  }

  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 1; i < points.length - 1; i++) {
    const midX = (points[i].x + points[i + 1].x) / 2;
    const midY = (points[i].y + points[i + 1].y) / 2;
    d += ` Q ${points[i].x.toFixed(1)} ${points[i].y.toFixed(1)} ${midX.toFixed(1)} ${midY.toFixed(1)}`;
  }
  const last = points[points.length - 1];
  d += ` L ${last.x.toFixed(1)} ${last.y.toFixed(1)}`;
  return d;
}

export function getElementBounds(el: WbElement): Bounds {
  if ((el.type === 'pen' || el.type === 'line' || el.type === 'arrow') && el.points && el.points.length > 0) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const pt of el.points) {
      const wx = el.x + pt.x;
      const wy = el.y + pt.y;
      if (wx < minX) minX = wx;
      if (wy < minY) minY = wy;
      if (wx > maxX) maxX = wx;
      if (wy > maxY) maxY = wy;
    }
    const pad = Math.max(el.strokeWidth, 4);
    if (maxX - minX < 2) {
      minX -= pad;
      maxX += pad;
    }
    if (maxY - minY < 2) {
      minY -= pad;
      maxY += pad;
    }
    return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
  }

  const x = el.width >= 0 ? el.x : el.x + el.width;
  const y = el.height >= 0 ? el.y : el.y + el.height;
  return {
    x,
    y,
    width: Math.abs(el.width),
    height: Math.abs(el.height),
  };
}

export function getCombinedBounds(elements: WbElement[]): Bounds | null {
  if (elements.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const el of elements) {
    const b = getElementBounds(el);
    if (b.x < minX) minX = b.x;
    if (b.y < minY) minY = b.y;
    if (b.x + b.width > maxX) maxX = b.x + b.width;
    if (b.y + b.height > maxY) maxY = b.y + b.height;
  }

  if (!Number.isFinite(minX)) return null;
  return {
    x: minX,
    y: minY,
    width: Math.max(1, maxX - minX),
    height: Math.max(1, maxY - minY),
  };
}

export function boundsIntersect(a: Bounds, b: Bounds): boolean {
  return (
    a.x <= b.x + b.width &&
    a.x + a.width >= b.x &&
    a.y <= b.y + b.height &&
    a.y + a.height >= b.y
  );
}

function segmentsCross(a1: WbPoint, a2: WbPoint, b1: WbPoint, b2: WbPoint): boolean {
  const cross = (o: WbPoint, p: WbPoint, q: WbPoint) =>
    (p.x - o.x) * (q.y - o.y) - (p.y - o.y) * (q.x - o.x);
  const onSeg = (p: WbPoint, q: WbPoint, r: WbPoint) =>
    q.x <= Math.max(p.x, r.x) &&
    q.x >= Math.min(p.x, r.x) &&
    q.y <= Math.max(p.y, r.y) &&
    q.y >= Math.min(p.y, r.y);

  const d1 = cross(b1, b2, a1);
  const d2 = cross(b1, b2, a2);
  const d3 = cross(a1, a2, b1);
  const d4 = cross(a1, a2, b2);

  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) {
    return true;
  }
  if (d1 === 0 && onSeg(b1, a1, b2)) return true;
  if (d2 === 0 && onSeg(b1, a2, b2)) return true;
  if (d3 === 0 && onSeg(a1, b1, a2)) return true;
  if (d4 === 0 && onSeg(a1, b2, a2)) return true;
  return false;
}

function segmentToSegmentDistance(a1: WbPoint, a2: WbPoint, b1: WbPoint, b2: WbPoint): number {
  if (segmentsCross(a1, a2, b1, b2)) return 0;
  return Math.min(
    perpendicularDistance(a1, b1, b2),
    perpendicularDistance(a2, b1, b2),
    perpendicularDistance(b1, a1, a2),
    perpendicularDistance(b2, a1, a2),
  );
}

function pointInBounds(pt: WbPoint, b: Bounds, pad: number): boolean {
  return (
    pt.x >= b.x - pad &&
    pt.x <= b.x + b.width + pad &&
    pt.y >= b.y - pad &&
    pt.y <= b.y + b.height + pad
  );
}

function segmentIntersectsBounds(a: WbPoint, b: WbPoint, bounds: Bounds, pad: number): boolean {
  if (pointInBounds(a, bounds, pad) || pointInBounds(b, bounds, pad)) return true;
  const minX = bounds.x - pad;
  const minY = bounds.y - pad;
  const maxX = bounds.x + bounds.width + pad;
  const maxY = bounds.y + bounds.height + pad;
  const tl = { x: minX, y: minY };
  const tr = { x: maxX, y: minY };
  const br = { x: maxX, y: maxY };
  const bl = { x: minX, y: maxY };
  return (
    segmentsCross(a, b, tl, tr) ||
    segmentsCross(a, b, tr, br) ||
    segmentsCross(a, b, br, bl) ||
    segmentsCross(a, b, bl, tl)
  );
}

/**
 * Accurate eraser hit-testing for a swept pointer segment (a -> b) with given world-space radius.
 */
export function doesSegmentHitElement(
  a: WbPoint,
  b: WbPoint,
  el: WbElement,
  radius: number,
): boolean {
  const strokeHalf = Math.max(el.strokeWidth ?? 2, 2) / 2;
  const hitRadius = radius + strokeHalf;

  if (el.type === 'pen') {
    const pts = el.points ?? [];
    if (pts.length === 0) return false;
    if (pts.length === 1) {
      const p = { x: el.x + pts[0].x, y: el.y + pts[0].y };
      return perpendicularDistance(p, a, b) <= hitRadius;
    }
    const bounds = getElementBounds(el);
    if (!segmentIntersectsBounds(a, b, bounds, hitRadius)) return false;
    for (let i = 0; i < pts.length - 1; i++) {
      const p1 = { x: el.x + pts[i].x, y: el.y + pts[i].y };
      const p2 = { x: el.x + pts[i + 1].x, y: el.y + pts[i + 1].y };
      if (segmentToSegmentDistance(a, b, p1, p2) <= hitRadius) {
        return true;
      }
    }
    return false;
  }

  if (el.type === 'line' || el.type === 'arrow') {
    const { start, end } = getLineEndpoints(el);
    return segmentToSegmentDistance(a, b, start, end) <= hitRadius;
  }

  const bounds = getElementBounds(el);
  return segmentIntersectsBounds(a, b, bounds, radius);
}

export function getLineEndpoints(el: WbElement): { start: WbPoint; end: WbPoint } {
  if (el.points && el.points.length >= 2) {
    const p0 = el.points[0];
    const p1 = el.points[el.points.length - 1];
    return {
      start: { x: el.x + p0.x, y: el.y + p0.y },
      end: { x: el.x + p1.x, y: el.y + p1.y },
    };
  }
  return {
    start: { x: el.x, y: el.y },
    end: { x: el.x + el.width, y: el.y + el.height },
  };
}

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function slugify(title: string): string {
  const cleaned = title
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'whiteboard';
}

function wrapTextLines(text: string, maxWidthPx: number, fontSize: number): string[] {
  const approxCharWidth = fontSize * 0.56;
  const maxChars = Math.max(8, Math.floor(maxWidthPx / approxCharWidth));
  const output: string[] = [];

  for (const paragraph of text.split('\n')) {
    if (!paragraph.trim()) {
      output.push('');
      continue;
    }
    const words = paragraph.split(/\s+/);
    let line = '';
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (candidate.length <= maxChars) {
        line = candidate;
      } else {
        if (line) output.push(line);
        line = word;
      }
    }
    if (line) output.push(line);
  }
  return output;
}

function renderSvgElementMarkup(el: WbElement): string {
  const opacity = el.opacity ?? 1;
  const stroke = el.stroke || '#0F172A';
  const fill = el.fill || 'transparent';
  const strokeWidth = el.strokeWidth ?? 2;
  const fontSize = el.fontSize ?? 15;

  switch (el.type) {
    case 'rect': {
      const b = getElementBounds(el);
      const rectMarkup = `<rect x="${b.x}" y="${b.y}" width="${b.width}" height="${b.height}" rx="8" fill="${escapeXml(fill)}" stroke="${escapeXml(stroke)}" stroke-width="${strokeWidth}" />`;
      if (!el.text) {
        return `<g opacity="${opacity}">${rectMarkup}</g>`;
      }
      const lines = wrapTextLines(el.text, b.width - 24, fontSize);
      const lineHeight = fontSize * 1.35;
      const startY = b.y + b.height / 2 - ((lines.length - 1) * lineHeight) / 2;
      const tspans = lines
        .map(
          (line, idx) =>
            `<tspan x="${b.x + b.width / 2}" y="${startY + idx * lineHeight}">${escapeXml(line)}</tspan>`,
        )
        .join('');
      return `<g opacity="${opacity}">${rectMarkup}<text text-anchor="middle" dominant-baseline="central" font-family="IBM Plex Sans, system-ui, sans-serif" font-size="${fontSize}" font-weight="500" fill="#0F172A">${tspans}</text></g>`;
    }

    case 'ellipse': {
      const b = getElementBounds(el);
      const cx = b.x + b.width / 2;
      const cy = b.y + b.height / 2;
      const ellipseMarkup = `<ellipse cx="${cx}" cy="${cy}" rx="${b.width / 2}" ry="${b.height / 2}" fill="${escapeXml(fill)}" stroke="${escapeXml(stroke)}" stroke-width="${strokeWidth}" />`;
      if (!el.text) {
        return `<g opacity="${opacity}">${ellipseMarkup}</g>`;
      }
      const lines = wrapTextLines(el.text, b.width * 0.72, fontSize);
      const lineHeight = fontSize * 1.35;
      const startY = cy - ((lines.length - 1) * lineHeight) / 2;
      const tspans = lines
        .map((line, idx) => `<tspan x="${cx}" y="${startY + idx * lineHeight}">${escapeXml(line)}</tspan>`)
        .join('');
      return `<g opacity="${opacity}">${ellipseMarkup}<text text-anchor="middle" dominant-baseline="central" font-family="IBM Plex Sans, system-ui, sans-serif" font-size="${fontSize}" font-weight="500" fill="#0F172A">${tspans}</text></g>`;
    }

    case 'diamond': {
      const b = getElementBounds(el);
      const cx = b.x + b.width / 2;
      const cy = b.y + b.height / 2;
      const pts = `${cx},${b.y} ${b.x + b.width},${cy} ${cx},${b.y + b.height} ${b.x},${cy}`;
      const polyMarkup = `<polygon points="${pts}" fill="${escapeXml(fill)}" stroke="${escapeXml(stroke)}" stroke-width="${strokeWidth}" stroke-linejoin="round" />`;
      if (!el.text) {
        return `<g opacity="${opacity}">${polyMarkup}</g>`;
      }
      const lines = wrapTextLines(el.text, b.width * 0.56, fontSize);
      const lineHeight = fontSize * 1.35;
      const startY = cy - ((lines.length - 1) * lineHeight) / 2;
      const tspans = lines
        .map((line, idx) => `<tspan x="${cx}" y="${startY + idx * lineHeight}">${escapeXml(line)}</tspan>`)
        .join('');
      return `<g opacity="${opacity}">${polyMarkup}<text text-anchor="middle" dominant-baseline="central" font-family="IBM Plex Sans, system-ui, sans-serif" font-size="${fontSize}" font-weight="500" fill="#0F172A">${tspans}</text></g>`;
    }

    case 'line': {
      const { start, end } = getLineEndpoints(el);
      return `<line x1="${start.x}" y1="${start.y}" x2="${end.x}" y2="${end.y}" stroke="${escapeXml(stroke)}" stroke-width="${strokeWidth}" stroke-linecap="round" opacity="${opacity}" />`;
    }

    case 'arrow': {
      const { start, end } = getLineEndpoints(el);
      const angle = Math.atan2(end.y - start.y, end.x - start.x);
      const headLen = Math.max(10, strokeWidth * 4.5);
      const p1x = end.x - headLen * Math.cos(angle - Math.PI / 6);
      const p1y = end.y - headLen * Math.sin(angle - Math.PI / 6);
      const p2x = end.x - headLen * Math.cos(angle + Math.PI / 6);
      const p2y = end.y - headLen * Math.sin(angle + Math.PI / 6);
      return `<g opacity="${opacity}"><line x1="${start.x}" y1="${start.y}" x2="${end.x}" y2="${end.y}" stroke="${escapeXml(stroke)}" stroke-width="${strokeWidth}" stroke-linecap="round" /><polyline points="${p1x.toFixed(1)},${p1y.toFixed(1)} ${end.x.toFixed(1)},${end.y.toFixed(1)} ${p2x.toFixed(1)},${p2y.toFixed(1)}" fill="none" stroke="${escapeXml(stroke)}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round" /></g>`;
    }

    case 'pen': {
      if (!el.points || el.points.length === 0) return '';
      const worldPts = el.points.map((p) => ({ x: el.x + p.x, y: el.y + p.y }));
      const d = pointsToSmoothSvgPath(worldPts);
      return `<path d="${d}" fill="none" stroke="${escapeXml(stroke)}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round" opacity="${opacity}" />`;
    }

    case 'sticky': {
      const b = getElementBounds(el);
      const rect = `<rect x="${b.x}" y="${b.y}" width="${b.width}" height="${b.height}" rx="8" fill="${escapeXml(fill === 'transparent' ? '#FEF08A' : fill)}" stroke="${escapeXml(stroke)}" stroke-width="${Math.max(1, strokeWidth)}" />`;
      if (!el.text) return `<g opacity="${opacity}">${rect}</g>`;
      const lines = wrapTextLines(el.text, b.width - 28, fontSize);
      const lineHeight = fontSize * 1.4;
      const tspans = lines
        .map(
          (line, idx) =>
            `<tspan x="${b.x + 14}" y="${b.y + 22 + idx * lineHeight}">${escapeXml(line)}</tspan>`,
        )
        .join('');
      return `<g opacity="${opacity}">${rect}<text font-family="IBM Plex Sans, system-ui, sans-serif" font-size="${fontSize}" fill="#0F172A">${tspans}</text></g>`;
    }

    case 'text': {
      const b = getElementBounds(el);
      const lines = wrapTextLines(el.text ?? '', Math.max(120, b.width), fontSize);
      const lineHeight = fontSize * 1.35;
      const tspans = lines
        .map(
          (line, idx) =>
            `<tspan x="${b.x}" y="${b.y + fontSize + idx * lineHeight}">${escapeXml(line)}</tspan>`,
        )
        .join('');
      return `<text opacity="${opacity}" font-family="IBM Plex Sans, system-ui, sans-serif" font-size="${fontSize}" font-weight="500" fill="${escapeXml(stroke)}">${tspans}</text>`;
    }

    case 'image': {
      const b = getElementBounds(el);
      if (!el.src) return '';
      return `<image x="${b.x}" y="${b.y}" width="${b.width}" height="${b.height}" href="${escapeXml(el.src)}" preserveAspectRatio="xMidYMid meet" opacity="${opacity}" />`;
    }
  }
}

export function serializeWhiteboardSvg(elements: WbElement[], title: string): {
  svg: string;
  width: number;
  height: number;
} {
  const bounds = getCombinedBounds(elements) ?? { x: 0, y: 0, width: 800, height: 500 };
  const padding = 48;
  const x = Math.floor(bounds.x - padding);
  const y = Math.floor(bounds.y - padding);
  const width = Math.ceil(bounds.width + padding * 2);
  const height = Math.ceil(bounds.height + padding * 2);

  const markup = elements.map(renderSvgElementMarkup).join('\n  ');
  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x} ${y} ${width} ${height}" width="${width}" height="${height}">
  <title>${escapeXml(title || 'Whiteboard')}</title>
  <rect x="${x}" y="${y}" width="${width}" height="${height}" fill="#FFFFFF" />
  ${markup}
</svg>`;
  return { svg, width, height };
}

export async function downloadWhiteboardSvg(elements: WbElement[], title: string): Promise<void> {
  const { svg } = serializeWhiteboardSvg(elements, title);
  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${slugify(title)}.svg`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function downloadWhiteboardPng(elements: WbElement[], title: string): Promise<void> {
  const { svg, width, height } = serializeWhiteboardSvg(elements, title);
  const scale = 2; // 2x Retina export
  const svgBlob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);

  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Failed to rasterize SVG'));
      img.src = url;
    });

    const canvas = document.createElement('canvas');
    canvas.width = Math.min(4096, Math.max(1, width * scale));
    canvas.height = Math.min(4096, Math.max(1, height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    const pngBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((blob) => resolve(blob), 'image/png'),
    );
    if (!pngBlob) return;

    const pngUrl = URL.createObjectURL(pngBlob);
    const link = document.createElement('a');
    link.href = pngUrl;
    link.download = `${slugify(title)}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(pngUrl), 1000);
  } finally {
    URL.revokeObjectURL(url);
  }
}
