import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent,
} from 'react';
import type { AwarenessUser } from '@/lib/yjs-client';
import { SlideCanvas } from './SlideRenderer';
import {
  SLIDE_HEIGHT,
  SLIDE_WIDTH,
  getSlideFontFamily,
  type PptxSlideData,
  type PptxSlideElement,
} from './types';

type ResizeHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

const RESIZE_HANDLES: Array<{ id: ResizeHandle; left: string; top: string; cursor: string }> = [
  { id: 'nw', left: '0%', top: '0%', cursor: 'nwse-resize' },
  { id: 'n', left: '50%', top: '0%', cursor: 'ns-resize' },
  { id: 'ne', left: '100%', top: '0%', cursor: 'nesw-resize' },
  { id: 'e', left: '100%', top: '50%', cursor: 'ew-resize' },
  { id: 'se', left: '100%', top: '100%', cursor: 'nwse-resize' },
  { id: 's', left: '50%', top: '100%', cursor: 'ns-resize' },
  { id: 'sw', left: '0%', top: '100%', cursor: 'nesw-resize' },
  { id: 'w', left: '0%', top: '50%', cursor: 'ew-resize' },
];

const SNAP_THRESHOLD = 6;
const MIN_ELEMENT_SIZE = 20;

interface DragState {
  mode: 'move' | 'resize';
  handle?: ResizeHandle;
  elementId: string;
  startClientX: number;
  startClientY: number;
  origin: { x: number; y: number; width: number; height: number };
}

interface SnapGuides {
  vertical: number | null;
  horizontal: number | null;
}

export interface SlideStageProps {
  slide: PptxSlideData;
  editable: boolean;
  selectedElementId: string | null;
  editingElementId: string | null;
  onSelectElement: (id: string | null) => void;
  onStartEditing: (id: string | null) => void;
  onUpdateElement: (id: string, patch: Partial<PptxSlideElement>) => void;
  onCursorMove?: (point: { x: number; y: number } | null) => void;
  remoteCursors: AwarenessUser[];
}

export function SlideStage({
  slide,
  editable,
  selectedElementId,
  editingElementId,
  onSelectElement,
  onStartEditing,
  onUpdateElement,
  onCursorMove,
  remoteCursors,
}: SlideStageProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [scale, setScale] = useState(0.8);
  const [drag, setDrag] = useState<DragState | null>(null);
  const [snapGuides, setSnapGuides] = useState<SnapGuides>({ vertical: null, horizontal: null });
  const [draftText, setDraftText] = useState('');

  // Keep latest scale in a ref for pointer handlers
  const scaleRef = useRef(scale);
  scaleRef.current = scale;

  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const computeScale = () => {
      const rect = el.getBoundingClientRect();
      const padX = rect.width < 520 ? 24 : 56;
      const padY = rect.height < 400 ? 24 : 48;
      const availW = Math.max(200, rect.width - padX);
      const availH = Math.max(120, rect.height - padY);
      const next = Math.min(availW / SLIDE_WIDTH, availH / SLIDE_HEIGHT, 1.35);
      setScale(Math.max(0.22, Number(next.toFixed(4))));
    };

    computeScale();
    const ro = new ResizeObserver(computeScale);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const selectedElement = slide.elements.find((el) => el.id === selectedElementId) ?? null;
  const editingElement = slide.elements.find((el) => el.id === editingElementId) ?? null;

  // Populate inline editor draft when entering editing mode
  useEffect(() => {
    if (!editingElement) return;
    if (editingElement.type === 'text') {
      setDraftText(editingElement.text);
    } else if (editingElement.type === 'list') {
      setDraftText(editingElement.items.join('\n'));
    } else if (editingElement.type === 'shape') {
      setDraftText(editingElement.text ?? '');
    }
    requestAnimationFrame(() => {
      const ta = textareaRef.current;
      if (ta) {
        ta.focus();
        ta.select();
      }
    });
  }, [editingElementId]); // eslint-disable-line react-hooks/exhaustive-deps

  const commitEditing = useCallback(
    (value: string) => {
      if (!editingElement) {
        onStartEditing(null);
        return;
      }
      if (editingElement.type === 'text') {
        onUpdateElement(editingElement.id, { text: value });
      } else if (editingElement.type === 'list') {
        const items = value
          .split('\n')
          .map((line) => line.replace(/^\s*[-*•]\s*/, ''));
        onUpdateElement(editingElement.id, { items: items.length > 0 ? items : [''] });
      } else if (editingElement.type === 'shape') {
        onUpdateElement(editingElement.id, { text: value });
      }
      onStartEditing(null);
    },
    [editingElement, onStartEditing, onUpdateElement],
  );

  // Global pointer move / up during drag or resize
  useEffect(() => {
    if (!drag) return;

    const handleMove = (e: globalThis.PointerEvent) => {
      const dx = (e.clientX - drag.startClientX) / scaleRef.current;
      const dy = (e.clientY - drag.startClientY) / scaleRef.current;

      if (drag.mode === 'move') {
        let nextX = Math.round(drag.origin.x + dx);
        let nextY = Math.round(drag.origin.y + dy);
        let vGuide: number | null = null;
        let hGuide: number | null = null;

        const centerX = nextX + drag.origin.width / 2;
        const centerY = nextY + drag.origin.height / 2;
        if (Math.abs(centerX - SLIDE_WIDTH / 2) <= SNAP_THRESHOLD) {
          nextX = Math.round(SLIDE_WIDTH / 2 - drag.origin.width / 2);
          vGuide = SLIDE_WIDTH / 2;
        }
        if (Math.abs(centerY - SLIDE_HEIGHT / 2) <= SNAP_THRESHOLD) {
          nextY = Math.round(SLIDE_HEIGHT / 2 - drag.origin.height / 2);
          hGuide = SLIDE_HEIGHT / 2;
        }

        // Clamp slightly within outer margin so elements aren't lost off-canvas
        nextX = Math.max(-drag.origin.width + 24, Math.min(SLIDE_WIDTH - 24, nextX));
        nextY = Math.max(-drag.origin.height + 24, Math.min(SLIDE_HEIGHT - 24, nextY));

        setSnapGuides({ vertical: vGuide, horizontal: hGuide });
        onUpdateElement(drag.elementId, { x: nextX, y: nextY });
        return;
      }

      // Resize
      const h = drag.handle!;
      let { x, y, width, height } = drag.origin;
      if (h.includes('e')) {
        width = Math.max(MIN_ELEMENT_SIZE, Math.round(drag.origin.width + dx));
      }
      if (h.includes('w')) {
        const rawW = Math.round(drag.origin.width - dx);
        width = Math.max(MIN_ELEMENT_SIZE, rawW);
        x = Math.round(drag.origin.x + (drag.origin.width - width));
      }
      if (h.includes('s')) {
        height = Math.max(MIN_ELEMENT_SIZE, Math.round(drag.origin.height + dy));
      }
      if (h.includes('n')) {
        const rawH = Math.round(drag.origin.height - dy);
        height = Math.max(MIN_ELEMENT_SIZE, rawH);
        y = Math.round(drag.origin.y + (drag.origin.height - height));
      }
      onUpdateElement(drag.elementId, { x, y, width, height });
    };

    const handleUp = () => {
      setDrag(null);
      setSnapGuides({ vertical: null, horizontal: null });
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };
  }, [drag, onUpdateElement]);

  const handleElementPointerDown = useCallback(
    (e: PointerEvent<HTMLDivElement>, el: PptxSlideElement) => {
      e.stopPropagation();
      if (!editable) return;
      if (editingElementId === el.id) return;
      if (editingElementId && editingElementId !== el.id) {
        commitEditing(draftText);
      }
      onSelectElement(el.id);
      if (e.button !== 0) return;

      setDrag({
        mode: 'move',
        elementId: el.id,
        startClientX: e.clientX,
        startClientY: e.clientY,
        origin: { x: el.x, y: el.y, width: el.width, height: el.height },
      });
    },
    [commitEditing, draftText, editable, editingElementId, onSelectElement],
  );

  const handleElementDoubleClick = useCallback(
    (e: MouseEvent<HTMLDivElement>, el: PptxSlideElement) => {
      e.stopPropagation();
      if (!editable) return;
      if (el.type === 'text' || el.type === 'list' || (el.type === 'shape' && el.shape !== 'line' && el.shape !== 'accent-bar')) {
        onSelectElement(el.id);
        onStartEditing(el.id);
      }
    },
    [editable, onSelectElement, onStartEditing],
  );

  const handleResizePointerDown = useCallback(
    (e: PointerEvent<HTMLButtonElement>, handle: ResizeHandle) => {
      e.stopPropagation();
      if (!editable || !selectedElement) return;
      setDrag({
        mode: 'resize',
        handle,
        elementId: selectedElement.id,
        startClientX: e.clientX,
        startClientY: e.clientY,
        origin: {
          x: selectedElement.x,
          y: selectedElement.y,
          width: selectedElement.width,
          height: selectedElement.height,
        },
      });
    },
    [editable, selectedElement],
  );

  const handleStagePointerMove = useCallback(
    (e: PointerEvent<HTMLDivElement>) => {
      if (!onCursorMove || !stageRef.current) return;
      const rect = stageRef.current.getBoundingClientRect();
      const x = Math.round((e.clientX - rect.left) / scaleRef.current);
      const y = Math.round((e.clientY - rect.top) / scaleRef.current);
      if (x >= 0 && x <= SLIDE_WIDTH && y >= 0 && y <= SLIDE_HEIGHT) {
        onCursorMove({ x, y });
      }
    },
    [onCursorMove],
  );

  const handleStagePointerLeave = useCallback(() => {
    onCursorMove?.(null);
  }, [onCursorMove]);

  const handleBackgroundPointerDown = useCallback(() => {
    if (editingElementId) {
      commitEditing(draftText);
    }
    onSelectElement(null);
  }, [commitEditing, draftText, editingElementId, onSelectElement]);

  const handleSizePx = Math.max(8, Math.round(9 / scale));

  return (
    <div
      ref={containerRef}
      onPointerDown={handleBackgroundPointerDown}
      className="relative flex flex-1 items-center justify-center overflow-hidden bg-canvas select-none"
      aria-label="Slide editing canvas"
    >
      {/* Scaled stage wrapper matching exact visual dimensions */}
      <div
        style={{
          width: `${Math.round(SLIDE_WIDTH * scale)}px`,
          height: `${Math.round(SLIDE_HEIGHT * scale)}px`,
          position: 'relative',
          flexShrink: 0,
        }}
      >
        <div
          ref={stageRef}
          onPointerMove={handleStagePointerMove}
          onPointerLeave={handleStagePointerLeave}
          onPointerDown={(e) => {
            e.stopPropagation();
            handleBackgroundPointerDown();
          }}
          className="relative overflow-hidden rounded-[2px] border border-border-strong bg-surface shadow-md"
          style={{
            width: `${SLIDE_WIDTH}px`,
            height: `${SLIDE_HEIGHT}px`,
            transform: `scale(${scale})`,
            transformOrigin: 'top left',
          }}
        >
          <SlideCanvas
            slide={slide}
            editingElementId={editingElementId}
            interactive={editable}
            onElementPointerDown={handleElementPointerDown}
            onElementDoubleClick={handleElementDoubleClick}
          />

          {/* Alignment snap guides */}
          {snapGuides.vertical !== null && (
            <div
              className="pointer-events-none absolute top-0 bottom-0 z-[9990]"
              style={{
                left: `${snapGuides.vertical}px`,
                width: `${Math.max(1, 1 / scale)}px`,
                backgroundColor: '#C2410C',
              }}
            />
          )}
          {snapGuides.horizontal !== null && (
            <div
              className="pointer-events-none absolute right-0 left-0 z-[9990]"
              style={{
                top: `${snapGuides.horizontal}px`,
                height: `${Math.max(1, 1 / scale)}px`,
                backgroundColor: '#C2410C',
              }}
            />
          )}

          {/* Selection outline & 8 resize handles */}
          {editable && selectedElement && editingElementId !== selectedElement.id && (
            <div
              className="pointer-events-none absolute z-[9991]"
              style={{
                left: `${selectedElement.x}px`,
                top: `${selectedElement.y}px`,
                width: `${selectedElement.width}px`,
                height: `${selectedElement.height}px`,
                transform: selectedElement.rotation
                  ? `rotate(${selectedElement.rotation}deg)`
                  : undefined,
                border: `${Math.max(1.5, 1.5 / scale)}px solid #1D4ED8`,
                boxSizing: 'border-box',
              }}
            >
              {RESIZE_HANDLES.map((h) => (
                <button
                  key={h.id}
                  type="button"
                  aria-label={`Resize ${h.id}`}
                  onPointerDown={(e) => handleResizePointerDown(e, h.id)}
                  className="pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 rounded-[2px] border border-brand bg-surface"
                  style={{
                    left: h.left,
                    top: h.top,
                    width: `${handleSizePx}px`,
                    height: `${handleSizePx}px`,
                    cursor: h.cursor,
                    borderWidth: `${Math.max(1.5, 1.5 / scale)}px`,
                  }}
                />
              ))}
            </div>
          )}

          {/* Inline editing overlay for text / list / shape */}
          {editable && editingElement && editingElement.type !== 'image' && (
            <textarea
              ref={textareaRef}
              value={draftText}
              onChange={(e) => {
                const next = e.target.value;
                setDraftText(next);
                if (editingElement.type === 'text') {
                  onUpdateElement(editingElement.id, { text: next });
                } else if (editingElement.type === 'list') {
                  onUpdateElement(editingElement.id, {
                    items: next.split('\n').map((l) => l.replace(/^\s*[-*•]\s*/, '')),
                  });
                } else if (editingElement.type === 'shape') {
                  onUpdateElement(editingElement.id, { text: next });
                }
              }}
              onPointerDown={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Escape') {
                  e.preventDefault();
                  commitEditing(draftText);
                }
              }}
              onBlur={() => commitEditing(draftText)}
              placeholder={editingElement.type === 'list' ? 'One bullet per line…' : 'Type text…'}
              aria-label="Edit element text"
              className="absolute z-[9992] resize-none select-text border border-brand bg-surface/95 p-1 outline-none"
              style={{
                left: `${editingElement.x}px`,
                top: `${editingElement.y}px`,
                width: `${editingElement.width}px`,
                height: `${editingElement.height}px`,
                fontSize: `${
                  editingElement.type === 'text' || editingElement.type === 'list'
                    ? editingElement.fontSize
                    : (editingElement.fontSize ?? 16)
                }px`,
                fontFamily:
                  editingElement.type === 'text'
                    ? getSlideFontFamily(editingElement.fontFamily)
                    : getSlideFontFamily('body'),
                fontWeight:
                  editingElement.fontWeight === 'bold'
                    ? 700
                    : editingElement.fontWeight === 'semibold'
                      ? 600
                      : editingElement.fontWeight === 'medium'
                        ? 500
                        : 400,
                fontStyle: editingElement.fontStyle === 'italic' ? 'italic' : 'normal',
                color:
                  editingElement.type === 'shape'
                    ? (editingElement.color ?? '#0F172A')
                    : editingElement.color,
                textAlign:
                  editingElement.type === 'text'
                    ? (editingElement.align ?? 'left')
                    : editingElement.type === 'shape'
                      ? (editingElement.align ?? 'center')
                      : (editingElement.align ?? 'left'),
                lineHeight:
                  editingElement.type === 'list'
                    ? (editingElement.lineHeight ?? 1.6)
                    : editingElement.type === 'text' && editingElement.fontSize >= 32
                      ? 1.16
                      : 1.38,
              }}
            />
          )}

          {/* Live collaborator cursors */}
          {remoteCursors.map((peer) => {
            if (!peer.cursor) return null;
            const inv = 1 / scale;
            return (
              <div
                key={peer.clientId}
                className="pointer-events-none absolute z-[9995]"
                style={{
                  left: `${peer.cursor.x}px`,
                  top: `${peer.cursor.y}px`,
                  transform: `scale(${inv})`,
                  transformOrigin: 'top left',
                }}
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 18 18"
                  fill="none"
                  className="block"
                  aria-hidden="true"
                >
                  <path
                    d="M2.2 1.8L15.4 7.4L9.2 9.4L7.2 15.6L2.2 1.8Z"
                    fill={peer.color || '#1D4ED8'}
                    stroke="#FFFFFF"
                    strokeWidth="1.5"
                    strokeLinejoin="round"
                  />
                </svg>
                <span
                  className="mt-0.5 ml-3 inline-block max-w-[140px] truncate rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap text-white shadow-sm"
                  style={{ backgroundColor: peer.color || '#1D4ED8' }}
                >
                  {peer.name}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Logical coordinate & zoom readout */}
      <div className="pointer-events-none absolute right-3 bottom-2.5 flex items-center gap-2 rounded-sm border border-border bg-surface/90 px-2 py-0.5 font-mono text-[11px] text-ink-secondary tabular-nums">
        <span>960×540</span>
        <span className="text-border-strong">|</span>
        <span>{Math.round(scale * 100)}%</span>
      </div>
    </div>
  );
}
