import { describe, expect, it } from 'vitest';
import {
  exportPptxToBuffer,
  parseDeckJson,
  pxToInchesX,
  pxToInchesY,
  sanitizeFileName,
  serializeDeckJson,
} from './exportPptx';
import type { PptxSlideData } from './types';

// 1x1 transparent PNG data URI for image export coverage
const TINY_PNG_DATA_URI =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

const sampleSlides: PptxSlideData[] = [
  {
    id: 'slide-1',
    layout: 'title',
    title: 'Overview',
    background: '#0F172A',
    notes: 'Opening speaker note for presenter.',
    elements: [
      {
        id: 'el-bar',
        type: 'shape',
        shape: 'accent-bar',
        x: 64,
        y: 160,
        width: 72,
        height: 6,
        fill: '#C2410C',
        stroke: 'transparent',
        strokeWidth: 0,
        zIndex: 1,
      },
      {
        id: 'el-title',
        type: 'text',
        text: 'CollabStudio Deck',
        x: 64,
        y: 184,
        width: 820,
        height: 92,
        fontSize: 48,
        fontWeight: 'bold',
        fontStyle: 'italic',
        fontFamily: 'display',
        color: '#F8FAFC',
        align: 'left',
        verticalAlign: 'middle',
        zIndex: 2,
      },
    ],
  },
  {
    id: 'slide-2',
    layout: 'blank',
    title: 'Shapes & Lists',
    background: '#FFFFFF',
    notes: 'Cover all shape variants and lists.',
    elements: [
      {
        id: 'el-list',
        type: 'list',
        items: ['Alpha milestone', 'Beta validation', 'Production launch'],
        ordered: false,
        x: 48,
        y: 48,
        width: 400,
        height: 200,
        fontSize: 20,
        color: '#0F172A',
        lineHeight: 1.6,
        zIndex: 1,
      },
      {
        id: 'el-olist',
        type: 'list',
        items: ['Step one', 'Step two'],
        ordered: true,
        x: 48,
        y: 260,
        width: 400,
        height: 160,
        fontSize: 18,
        color: '#334155',
        zIndex: 2,
      },
      {
        id: 'el-rect',
        type: 'shape',
        shape: 'rect',
        x: 480,
        y: 48,
        width: 140,
        height: 80,
        fill: '#EFF6FF',
        stroke: '#1D4ED8',
        strokeWidth: 2,
        text: 'Rect',
        color: '#1D4ED8',
        zIndex: 2,
      },
      {
        id: 'el-rrect',
        type: 'shape',
        shape: 'rounded-rect',
        x: 640,
        y: 48,
        width: 140,
        height: 80,
        fill: '#FFF7ED',
        stroke: '#C2410C',
        strokeWidth: 1,
        borderRadius: 12,
        zIndex: 2,
      },
      {
        id: 'el-ellipse',
        type: 'shape',
        shape: 'ellipse',
        x: 480,
        y: 150,
        width: 90,
        height: 90,
        fill: '#F0FDFA',
        stroke: '#0F766E',
        strokeWidth: 2,
        zIndex: 2,
      },
      {
        id: 'el-tri',
        type: 'shape',
        shape: 'triangle',
        x: 590,
        y: 150,
        width: 90,
        height: 90,
        fill: '#EFF6FF',
        stroke: '#1D4ED8',
        strokeWidth: 2,
        zIndex: 2,
      },
      {
        id: 'el-arrow',
        type: 'shape',
        shape: 'arrow',
        x: 700,
        y: 165,
        width: 120,
        height: 54,
        fill: '#C2410C',
        stroke: 'transparent',
        strokeWidth: 0,
        zIndex: 2,
      },
      {
        id: 'el-line',
        type: 'shape',
        shape: 'line',
        x: 480,
        y: 268,
        width: 340,
        height: 4,
        fill: 'transparent',
        stroke: '#475569',
        strokeWidth: 2,
        zIndex: 2,
      },
      {
        id: 'el-img',
        type: 'image',
        src: TINY_PNG_DATA_URI,
        alt: 'Pixel',
        fit: 'contain',
        x: 480,
        y: 300,
        width: 120,
        height: 120,
        zIndex: 3,
      },
    ],
  },
];

describe('exportPptx', () => {
  it('maps 960x540 logical coordinates precisely to 10x5.625 inches', () => {
    expect(pxToInchesX(0)).toBe(0);
    expect(pxToInchesX(960)).toBe(10);
    expect(pxToInchesX(480)).toBe(5);
    expect(pxToInchesY(0)).toBe(0);
    expect(pxToInchesY(540)).toBe(5.625);
    expect(pxToInchesY(270)).toBe(2.8125);
  });

  it('sanitizes exported file names cleanly', () => {
    expect(sanitizeFileName('Q4 Product: Launch / Deck?')).toBe('Q4-Product-Launch-Deck');
    expect(sanitizeFileName('   ')).toBe('presentation');
  });

  it('generates a valid non-empty PPTX zip archive (PK magic bytes)', async () => {
    const buffer = await exportPptxToBuffer(sampleSlides, 'Unit Test Deck', 'studio');
    expect(buffer).toBeInstanceOf(Uint8Array);
    expect(buffer.byteLength).toBeGreaterThan(1000);
    // ZIP local file header signature: 0x50 0x4B 0x03 0x04 ("PK\x03\x04")
    expect(buffer[0]).toBe(0x50);
    expect(buffer[1]).toBe(0x4b);
    expect(buffer[2]).toBe(0x03);
    expect(buffer[3]).toBe(0x04);
  });

  it('round-trips deck JSON backup cleanly', () => {
    const json = serializeDeckJson(sampleSlides, 'Backup Deck', 'deep-navy');
    const parsed = parseDeckJson(json);
    expect(parsed.themeId).toBe('deep-navy');
    expect(parsed.slides).toHaveLength(2);
    expect(parsed.slides[0].notes).toBe('Opening speaker note for presenter.');
    expect(parsed.slides[1].elements).toHaveLength(sampleSlides[1].elements.length);
  });
});
