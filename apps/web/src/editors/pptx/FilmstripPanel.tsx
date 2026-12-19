import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Copy, Plus, Trash2 } from 'lucide-react';
import { cn, getInitials } from '@/lib/utils';
import type { AwarenessUser } from '@/lib/yjs-client';
import { SlideCanvas } from './SlideRenderer';
import {
  LAYOUT_OPTIONS,
  SLIDE_HEIGHT,
  SLIDE_WIDTH,
  deriveSlideTitle,
  type PptxSlideData,
  type SlideLayout,
} from './types';

const THUMB_WIDTH = 156;
const THUMB_SCALE = THUMB_WIDTH / SLIDE_WIDTH;
const THUMB_HEIGHT = Math.round(SLIDE_HEIGHT * THUMB_SCALE);

export interface FilmstripPanelProps {
  slides: PptxSlideData[];
  activeIndex: number;
  editable: boolean;
  remoteUsers: AwarenessUser[];
  onSelectSlide: (index: number) => void;
  onAddSlide: (layout: SlideLayout) => void;
  onDuplicateSlide: (index: number) => void;
  onDeleteSlide: (index: number) => void;
  onMoveSlide: (fromIndex: number, toIndex: number) => void;
}

export function FilmstripPanel({
  slides,
  activeIndex,
  editable,
  remoteUsers,
  onSelectSlide,
  onAddSlide,
  onDuplicateSlide,
  onDeleteSlide,
  onMoveSlide,
}: FilmstripPanelProps) {
  const [addOpen, setAddOpen] = useState(false);
  const addMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!addOpen) return;
    const onDown = (e: MouseEvent) => {
      if (addMenuRef.current && !addMenuRef.current.contains(e.target as Node)) {
        setAddOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAddOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [addOpen]);

  return (
    <aside
      aria-label="Slide filmstrip"
      className="flex h-full w-[212px] shrink-0 flex-col border-r border-border bg-surface"
    >
      {/* Header + Add Slide */}
      <div className="flex items-center justify-between border-b border-border px-3 py-2.5">
        <span className="text-[12px] font-semibold tracking-tight text-ink">
          Slides{' '}
          <span className="ml-1 font-mono text-[11px] font-medium text-ink-tertiary tabular-nums">
            {slides.length}
          </span>
        </span>
        {editable && (
          <div className="relative" ref={addMenuRef}>
            <button
              type="button"
              onClick={() => setAddOpen((prev) => !prev)}
              aria-expanded={addOpen}
              aria-haspopup="menu"
              className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-sm border border-border bg-surface px-2 text-[12px] font-medium text-ink transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            >
              <Plus className="h-3.5 w-3.5 text-pptx" />
              New
            </button>
            {addOpen && (
              <div
                role="menu"
                aria-label="Slide layout presets"
                className="absolute top-full right-0 z-40 mt-1.5 w-52 rounded-md border border-border bg-surface p-1 shadow-md"
              >
                <div className="px-2.5 py-1.5 text-[11px] font-semibold tracking-wide text-ink-tertiary uppercase">
                  Choose layout
                </div>
                {LAYOUT_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setAddOpen(false);
                      onAddSlide(opt.id);
                    }}
                    className="flex w-full cursor-pointer flex-col items-start rounded-sm px-2.5 py-1.5 text-left transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand"
                  >
                    <span className="text-[13px] font-medium text-ink">{opt.label}</span>
                    <span className="text-[11px] text-ink-tertiary">{opt.description}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Scrollable thumbnail stack */}
      <div className="flex-1 overflow-y-auto px-2.5 py-3">
        <div className="flex flex-col gap-2.5">
          {slides.map((slide, index) => {
            const isActive = index === activeIndex;
            const slidePeers = remoteUsers.filter((u) => u.activeSlideIndex === index);

            return (
              <div
                key={slide.id}
                className={cn(
                  'group relative flex items-start gap-2 rounded-md p-1.5 transition-colors',
                  isActive ? 'bg-pptx-soft' : 'hover:bg-muted/70',
                )}
              >
                {/* Index number */}
                <span
                  className={cn(
                    'w-4 shrink-0 pt-0.5 text-right font-mono text-[11px] tabular-nums',
                    isActive ? 'font-semibold text-pptx' : 'text-ink-tertiary',
                  )}
                >
                  {index + 1}
                </span>

                <div className="min-w-0 flex-1">
                  {/* Thumbnail button + hover slide controls */}
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => onSelectSlide(index)}
                      aria-label={`Select slide ${index + 1}: ${deriveSlideTitle(slide, index)}`}
                      aria-current={isActive ? 'true' : undefined}
                      className={cn(
                        'relative block cursor-pointer overflow-hidden rounded-[4px] border bg-surface transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand',
                        isActive
                          ? 'border-pptx ring-1 ring-pptx/40'
                          : 'border-border group-hover:border-border-strong',
                      )}
                      style={{ width: `${THUMB_WIDTH}px`, height: `${THUMB_HEIGHT}px` }}
                    >
                      <div
                        className="pointer-events-none"
                        style={{
                          width: `${SLIDE_WIDTH}px`,
                          height: `${SLIDE_HEIGHT}px`,
                          transform: `scale(${THUMB_SCALE})`,
                          transformOrigin: 'top left',
                        }}
                      >
                        <SlideCanvas slide={slide} />
                      </div>

                      {/* Live remote collaborator avatars on this slide */}
                      {slidePeers.length > 0 && (
                        <div className="absolute right-1 bottom-1 flex -space-x-1">
                          {slidePeers.slice(0, 3).map((peer) => (
                            <span
                              key={peer.clientId}
                              title={`${peer.name} is viewing this slide`}
                              className="inline-flex h-5 w-5 items-center justify-center rounded-full border border-surface text-[11px] font-semibold text-white shadow-sm"
                              style={{ backgroundColor: peer.color || '#1D4ED8' }}
                            >
                              {getInitials(peer.name).slice(0, 1)}
                            </span>
                          ))}
                          {slidePeers.length > 3 && (
                            <span className="inline-flex h-5 w-5 items-center justify-center rounded-full border border-surface bg-ink text-[11px] font-medium text-white">
                              +{slidePeers.length - 3}
                            </span>
                          )}
                        </div>
                      )}
                    </button>

                    {editable && (
                      <div
                        className={cn(
                          'absolute top-1 right-1 flex items-center gap-0.5 rounded-[4px] border border-border bg-surface/95 p-0.5 shadow-sm transition-opacity',
                          'opacity-0 group-hover:opacity-100 focus-within:opacity-100',
                        )}
                      >
                        <button
                          type="button"
                          disabled={index === 0}
                          onClick={() => onMoveSlide(index, index - 1)}
                          title="Move slide up"
                          aria-label={`Move slide ${index + 1} up`}
                          className="flex h-5 w-5 cursor-pointer items-center justify-center rounded-[3px] text-ink-secondary hover:bg-muted hover:text-ink disabled:cursor-not-allowed disabled:opacity-35"
                        >
                          <ArrowUp className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          disabled={index === slides.length - 1}
                          onClick={() => onMoveSlide(index, index + 1)}
                          title="Move slide down"
                          aria-label={`Move slide ${index + 1} down`}
                          className="flex h-5 w-5 cursor-pointer items-center justify-center rounded-[3px] text-ink-secondary hover:bg-muted hover:text-ink disabled:cursor-not-allowed disabled:opacity-35"
                        >
                          <ArrowDown className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDuplicateSlide(index)}
                          title="Duplicate slide"
                          aria-label={`Duplicate slide ${index + 1}`}
                          className="flex h-5 w-5 cursor-pointer items-center justify-center rounded-[3px] text-ink-secondary hover:bg-muted hover:text-ink"
                        >
                          <Copy className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          disabled={slides.length <= 1}
                          onClick={() => onDeleteSlide(index)}
                          title="Delete slide"
                          aria-label={`Delete slide ${index + 1}`}
                          className="flex h-5 w-5 cursor-pointer items-center justify-center rounded-[3px] text-ink-secondary hover:bg-danger-soft hover:text-danger disabled:cursor-not-allowed disabled:opacity-35"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Full-width slide title */}
                  <div className="mt-1.5 flex items-center">
                    <span
                      className={cn(
                        'truncate text-[12px] leading-snug',
                        isActive ? 'font-medium text-ink' : 'text-ink-secondary',
                      )}
                    >
                      {deriveSlideTitle(slide, index)}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </aside>
  );
}
