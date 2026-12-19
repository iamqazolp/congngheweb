import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, StickyNote, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { SlideCanvas } from './SlideRenderer';
import { SLIDE_HEIGHT, SLIDE_WIDTH, type PptxSlideData } from './types';

export interface PresentModeProps {
  slides: PptxSlideData[];
  initialIndex: number;
  title: string;
  onExit: () => void;
}

export function PresentMode({ slides, initialIndex, title, onExit }: PresentModeProps) {
  const overlayRef = useRef<HTMLDivElement>(null);
  const stageAreaRef = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(
    Math.max(0, Math.min(slides.length - 1, initialIndex)),
  );
  const [showNotes, setShowNotes] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [scale, setScale] = useState(1);

  const safeIndex = Math.max(0, Math.min(slides.length - 1, index));
  const slide = slides[safeIndex];

  const goPrev = useCallback(() => {
    setIndex((prev) => Math.max(0, prev - 1));
  }, []);

  const goNext = useCallback(() => {
    setIndex((prev) => Math.min(slides.length - 1, prev + 1));
  }, [slides.length]);

  const handleExit = useCallback(() => {
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }
    onExit();
  }, [onExit]);

  // Attempt native Fullscreen API with graceful overlay fallback
  useEffect(() => {
    const el = overlayRef.current;
    if (!el || typeof el.requestFullscreen !== 'function') return;
    el.requestFullscreen().catch(() => {
      // Fallback overlay mode already active
    });
    const onFullscreenChange = () => {
      if (!document.fullscreenElement) {
        onExit();
      }
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      if (document.fullscreenElement === el) {
        document.exitFullscreen().catch(() => {});
      }
    };
  }, [onExit]);

  // Responsive 16:9 fit
  useLayoutEffect(() => {
    const area = stageAreaRef.current;
    if (!area) return;
    const update = () => {
      const rect = area.getBoundingClientRect();
      const pad = 32;
      const next = Math.min(
        Math.max(200, rect.width - pad) / SLIDE_WIDTH,
        Math.max(120, rect.height - pad) / SLIDE_HEIGHT,
      );
      setScale(Math.max(0.25, next));
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(area);
    return () => ro.disconnect();
  }, [showNotes]);

  // Keyboard navigation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown' || e.key === ' ' || e.key === 'PageDown') {
        e.preventDefault();
        goNext();
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp' || e.key === 'PageUp') {
        e.preventDefault();
        goPrev();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        handleExit();
      } else if (e.key.toLowerCase() === 'n') {
        e.preventDefault();
        setShowNotes((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [goNext, goPrev, handleExit]);

  if (!slide) return null;

  return (
    <div
      ref={overlayRef}
      role="dialog"
      aria-modal="true"
      aria-label={`Presenting ${title}`}
      onMouseMove={() => setControlsVisible(true)}
      className="fixed inset-0 z-50 flex flex-col bg-[#0F172A] text-white select-none"
    >
      {/* Main slide area */}
      <div
        ref={stageAreaRef}
        onClick={goNext}
        className="flex flex-1 cursor-pointer items-center justify-center overflow-hidden"
      >
        <div
          style={{
            width: `${Math.round(SLIDE_WIDTH * scale)}px`,
            height: `${Math.round(SLIDE_HEIGHT * scale)}px`,
            position: 'relative',
            flexShrink: 0,
          }}
        >
          <div
            className="overflow-hidden rounded-[2px] shadow-lg"
            style={{
              width: `${SLIDE_WIDTH}px`,
              height: `${SLIDE_HEIGHT}px`,
              transform: `scale(${scale})`,
              transformOrigin: 'top left',
            }}
          >
            <SlideCanvas slide={slide} />
          </div>
        </div>
      </div>

      {/* Optional Speaker Notes overlay */}
      {showNotes && (
        <div className="mx-auto mb-2 w-full max-w-3xl px-4">
          <div className="rounded-md border border-white/15 bg-[#1E293B] px-4 py-3">
            <div className="mb-1 text-[11px] font-semibold tracking-wide text-slate-300 uppercase">
              Speaker Notes
            </div>
            <p className="max-h-28 overflow-y-auto text-[14px] leading-relaxed text-slate-100 whitespace-pre-wrap">
              {slide.notes?.trim() ? slide.notes : 'No notes for this slide.'}
            </p>
          </div>
        </div>
      )}

      {/* Bottom hover control bar */}
      <div
        className={cn(
          'flex items-center justify-center pb-5 transition-opacity duration-200',
          controlsVisible ? 'opacity-100' : 'opacity-0 hover:opacity-100',
        )}
      >
        <div className="flex items-center gap-1 rounded-full border border-white/15 bg-[#1E293B]/95 px-2.5 py-1.5 shadow-lg">
          <button
            type="button"
            disabled={safeIndex === 0}
            onClick={(e) => {
              e.stopPropagation();
              goPrev();
            }}
            aria-label="Previous slide"
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-slate-100 transition-colors hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-35"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>

          <span className="px-3 font-mono text-[12px] font-medium text-slate-100 tabular-nums">
            Slide {safeIndex + 1} / {slides.length}
          </span>

          <button
            type="button"
            disabled={safeIndex === slides.length - 1}
            onClick={(e) => {
              e.stopPropagation();
              goNext();
            }}
            aria-label="Next slide"
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-slate-100 transition-colors hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-35"
          >
            <ChevronRight className="h-4 w-4" />
          </button>

          <div className="mx-1 h-4 w-px bg-white/15" />

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setShowNotes((prev) => !prev);
            }}
            aria-label="Toggle speaker notes"
            aria-pressed={showNotes}
            className={cn(
              'inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-2.5 text-[12px] font-medium transition-colors',
              showNotes ? 'bg-white/20 text-white' : 'text-slate-200 hover:bg-white/10',
            )}
          >
            <StickyNote className="h-3.5 w-3.5" />
            Notes
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handleExit();
            }}
            aria-label="Exit presentation"
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-2.5 text-[12px] font-medium text-slate-100 transition-colors hover:bg-white/10"
          >
            <X className="h-3.5 w-3.5" />
            Exit
          </button>
        </div>
      </div>
    </div>
  );
}
