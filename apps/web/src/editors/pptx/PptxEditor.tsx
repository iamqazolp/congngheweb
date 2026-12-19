import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from 'react';
import * as Y from 'yjs';
import {
  ArrowRight,
  ChevronDown,
  Circle,
  FileJson,
  ImagePlus,
  List,
  Minus,
  PanelLeft,
  PanelRight,
  Redo2,
  Shapes,
  Square,
  Triangle,
  Type,
  Undo2,
  Upload,
} from 'lucide-react';
import { canEdit } from '@collabstudio/shared';
import type { AwarenessUser } from '@/lib/yjs-client';
import { cn } from '@/lib/utils';
import type { BaseEditorProps } from '../types';
import { FilmstripPanel } from './FilmstripPanel';
import { ImageInsertModal } from './ImageInsertModal';
import { InspectorPanel } from './InspectorPanel';
import { PresentMode } from './PresentMode';
import { SlideStage } from './SlideStage';
import { SpeakerNotesDrawer } from './SpeakerNotesDrawer';
import {
  downloadJsonBackup,
  downloadPptx,
  parseDeckJson,
} from './exportPptx';
import {
  SHAPE_OPTIONS,
  applyThemeToSlide,
  cloneValue,
  createDefaultElement,
  createSlideFromLayout,
  getNextZIndex,
  makeId,
  resolveTheme,
  type PptxShapeKind,
  type PptxSlideData,
  type PptxSlideElement,
  type SlideLayout,
  type StudioThemePreset,
} from './types';

export type PptxEditorProps = BaseEditorProps;

const LOCAL_ORIGIN = 'pptx-local-edit';

function ShapeIcon({ kind }: { kind: PptxShapeKind }) {
  switch (kind) {
    case 'rounded-rect':
      return <Square className="h-3.5 w-3.5 rounded-[3px]" />;
    case 'ellipse':
      return <Circle className="h-3.5 w-3.5" />;
    case 'triangle':
      return <Triangle className="h-3.5 w-3.5" />;
    case 'arrow':
      return <ArrowRight className="h-3.5 w-3.5" />;
    case 'line':
      return <Minus className="h-3.5 w-3.5" />;
    case 'rect':
    default:
      return <Square className="h-3.5 w-3.5" />;
  }
}

function readSlidesFromDoc(ydoc: Y.Doc): PptxSlideData[] {
  const arr = ydoc.getArray<PptxSlideData>('slides');
  return arr.toArray().map((s) => cloneValue(s));
}

function readThemeIdFromDoc(ydoc: Y.Doc): string {
  const meta = ydoc.getMap<unknown>('meta');
  const val = meta.get('themeId');
  return typeof val === 'string' && val ? val : 'studio';
}

export function PptxEditor({
  ydoc,
  provider,
  role,
  documentTitle,
  onExportRef,
}: PptxEditorProps) {
  const editable = canEdit(role);

  const [slides, setSlides] = useState<PptxSlideData[]>(() => readSlidesFromDoc(ydoc));
  const [themeId, setThemeId] = useState<string>(() => readThemeIdFromDoc(ydoc));
  const [activeIndex, setActiveIndex] = useState(0);
  const [selectedElementId, setSelectedElementId] = useState<string | null>(null);
  const [editingElementId, setEditingElementId] = useState<string | null>(null);
  const [notesOpen, setNotesOpen] = useState(false);
  const [presentOpen, setPresentOpen] = useState(false);
  const [imageModalOpen, setImageModalOpen] = useState(false);
  const [shapeMenuOpen, setShapeMenuOpen] = useState(false);
  const [showFilmstrip, setShowFilmstrip] = useState(true);
  const [showInspector, setShowInspector] = useState(true);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [notice, setNotice] = useState<{ text: string; tone: 'info' | 'danger' } | null>(null);
  const [remoteUsers, setRemoteUsers] = useState<AwarenessUser[]>([]);

  const undoManagerRef = useRef<Y.UndoManager | null>(null);
  const shapeMenuRef = useRef<HTMLDivElement>(null);
  const importInputRef = useRef<HTMLInputElement>(null);
  const cursorTimerRef = useRef<number | null>(null);
  const seededDocsRef = useRef<WeakSet<Y.Doc>>(new WeakSet());

  const showNotice = useCallback((text: string, tone: 'info' | 'danger' = 'info') => {
    setNotice({ text, tone });
    window.setTimeout(() => {
      setNotice((prev) => (prev?.text === text ? null : prev));
    }, 3200);
  }, []);

  // Rebind cleanly whenever `ydoc` instance changes (e.g. Version History restore)
  useEffect(() => {
    const slidesArr = ydoc.getArray<PptxSlideData>('slides');
    const metaMap = ydoc.getMap<unknown>('meta');

    const syncFromDoc = () => {
      const nextSlides = slidesArr.toArray().map((s) => cloneValue(s));
      setSlides(nextSlides);
      setActiveIndex((prev) =>
        nextSlides.length === 0 ? 0 : Math.max(0, Math.min(nextSlides.length - 1, prev)),
      );
      const nextTheme = metaMap.get('themeId');
      if (typeof nextTheme === 'string' && nextTheme) {
        setThemeId(nextTheme);
      }
    };

    const um = new Y.UndoManager([slidesArr], {
      trackedOrigins: new Set([LOCAL_ORIGIN]),
      captureTimeout: 450,
    });
    undoManagerRef.current = um;

    const updateUndoRedo = () => {
      setCanUndo(um.undoStack.length > 0);
      setCanRedo(um.redoStack.length > 0);
    };
    um.on('stack-item-added', updateUndoRedo);
    um.on('stack-item-popped', updateUndoRedo);
    um.on('stack-cleared', updateUndoRedo);

    slidesArr.observe(syncFromDoc);
    metaMap.observe(syncFromDoc);
    syncFromDoc();
    updateUndoRedo();

    // Seed initial clean Title Slide if empty for an editor/owner (once per doc)
    const maybeSeed = () => {
      if (!editable) return;
      if (slidesArr.length > 0) return;
      if (seededDocsRef.current.has(ydoc)) return;
      seededDocsRef.current.add(ydoc);
      ydoc.transact(() => {
        if (slidesArr.length === 0) {
          metaMap.set('themeId', 'studio');
          metaMap.set('aspectRatio', '16:9');
          metaMap.set('version', 1);
          slidesArr.insert(0, [createSlideFromLayout('title', 'studio', 1)]);
        }
      }, LOCAL_ORIGIN);
    };

    let seedTimer: number | null = null;
    if (editable && slidesArr.length === 0) {
      if (provider.synced) {
        maybeSeed();
      } else {
        // Brief grace window so remote WebSocket state arrives before seeding
        seedTimer = window.setTimeout(maybeSeed, 320);
      }
    }

    return () => {
      if (seedTimer !== null) window.clearTimeout(seedTimer);
      slidesArr.unobserve(syncFromDoc);
      metaMap.unobserve(syncFromDoc);
      um.off('stack-item-added', updateUndoRedo);
      um.off('stack-item-popped', updateUndoRedo);
      um.off('stack-cleared', updateUndoRedo);
      um.destroy();
      if (undoManagerRef.current === um) undoManagerRef.current = null;
    };
  }, [ydoc, editable, provider.synced]);

  const safeActiveIndex = slides.length === 0 ? 0 : Math.max(0, Math.min(slides.length - 1, activeIndex));
  const activeSlide = slides[safeActiveIndex] ?? null;

  const selectedElement = useMemo(() => {
    if (!activeSlide || !selectedElementId) return null;
    return activeSlide.elements.find((el) => el.id === selectedElementId) ?? null;
  }, [activeSlide, selectedElementId]);

  // Clear element selection if active slide changes or element disappears
  useEffect(() => {
    if (!activeSlide) {
      setSelectedElementId(null);
      setEditingElementId(null);
      return;
    }
    if (selectedElementId && !activeSlide.elements.some((el) => el.id === selectedElementId)) {
      setSelectedElementId(null);
      setEditingElementId(null);
    }
  }, [activeSlide, selectedElementId]);

  // Live awareness: broadcast local activeSlideIndex & read remote peers
  useEffect(() => {
    provider.awareness.setLocalStateField('activeSlideIndex', safeActiveIndex);
  }, [provider.awareness, safeActiveIndex]);

  useEffect(() => {
    const readPeers = () => {
      const states = provider.awareness.getStates();
      const peers: AwarenessUser[] = [];
      states.forEach((state, clientId) => {
        if (clientId === ydoc.clientID) return;
        const user = state.user as
          | { id?: string; name?: string; color?: string; role?: AwarenessUser['role'] }
          | undefined;
        if (!user?.name) return;
        peers.push({
          clientId,
          id: user.id ?? String(clientId),
          name: user.name,
          color: user.color ?? '#1D4ED8',
          role: user.role,
          activeSlideIndex:
            typeof state.activeSlideIndex === 'number' ? state.activeSlideIndex : undefined,
          cursor: (state.cursor as { x: number; y: number } | null | undefined) ?? null,
        });
      });
      setRemoteUsers(peers);
    };

    readPeers();
    provider.awareness.on('change', readPeers);
    return () => {
      provider.awareness.off('change', readPeers);
      provider.awareness.setLocalStateField('cursor', null);
    };
  }, [provider.awareness, ydoc.clientID]);

  const handleCursorMove = useCallback(
    (point: { x: number; y: number } | null) => {
      if (point === null) {
        if (cursorTimerRef.current !== null) {
          window.clearTimeout(cursorTimerRef.current);
          cursorTimerRef.current = null;
        }
        provider.awareness.setLocalStateField('cursor', null);
        return;
      }
      if (cursorTimerRef.current !== null) return;
      provider.awareness.setLocalStateField('cursor', point);
      cursorTimerRef.current = window.setTimeout(() => {
        cursorTimerRef.current = null;
      }, 40);
    },
    [provider.awareness],
  );

  // Clean up timer on unmount
  useEffect(() => {
    return () => {
      if (cursorTimerRef.current !== null) {
        window.clearTimeout(cursorTimerRef.current);
      }
    };
  }, []);

  // Close shape dropdown on outside click
  useEffect(() => {
    if (!shapeMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (shapeMenuRef.current && !shapeMenuRef.current.contains(e.target as Node)) {
        setShapeMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShapeMenuOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [shapeMenuOpen]);

  // -------------------------------------------------------------------------
  // Yjs Mutation Helpers
  // -------------------------------------------------------------------------

  const replaceSlideAt = useCallback(
    (index: number, updater: (slide: PptxSlideData) => PptxSlideData) => {
      if (!editable) return;
      const slidesArr = ydoc.getArray<PptxSlideData>('slides');
      if (index < 0 || index >= slidesArr.length) return;
      ydoc.transact(() => {
        const current = cloneValue(slidesArr.get(index));
        const next = updater(current);
        slidesArr.delete(index, 1);
        slidesArr.insert(index, [next]);
      }, LOCAL_ORIGIN);
    },
    [editable, ydoc],
  );

  const handleAddSlide = useCallback(
    (layout: SlideLayout) => {
      if (!editable) return;
      const slidesArr = ydoc.getArray<PptxSlideData>('slides');
      const insertAt = Math.min(slidesArr.length, safeActiveIndex + 1);
      const nextSlide = createSlideFromLayout(layout, themeId, slidesArr.length + 1);
      ydoc.transact(() => {
        slidesArr.insert(insertAt, [nextSlide]);
      }, LOCAL_ORIGIN);
      setActiveIndex(insertAt);
      setSelectedElementId(null);
      setEditingElementId(null);
    },
    [editable, safeActiveIndex, themeId, ydoc],
  );

  const handleDuplicateSlide = useCallback(
    (index: number) => {
      if (!editable) return;
      const slidesArr = ydoc.getArray<PptxSlideData>('slides');
      if (index < 0 || index >= slidesArr.length) return;
      const copy = cloneValue(slidesArr.get(index));
      copy.id = makeId('slide');
      copy.elements = copy.elements.map((el) => ({ ...el, id: makeId('el') }));
      ydoc.transact(() => {
        slidesArr.insert(index + 1, [copy]);
      }, LOCAL_ORIGIN);
      setActiveIndex(index + 1);
      setSelectedElementId(null);
    },
    [editable, ydoc],
  );

  const handleDeleteSlide = useCallback(
    (index: number) => {
      if (!editable) return;
      const slidesArr = ydoc.getArray<PptxSlideData>('slides');
      if (slidesArr.length <= 1) return;
      ydoc.transact(() => {
        slidesArr.delete(index, 1);
      }, LOCAL_ORIGIN);
      setActiveIndex((prev) => Math.max(0, Math.min(slidesArr.length - 1, prev > index ? prev - 1 : prev)));
      setSelectedElementId(null);
      setEditingElementId(null);
    },
    [editable, ydoc],
  );

  const handleMoveSlide = useCallback(
    (fromIndex: number, toIndex: number) => {
      if (!editable) return;
      const slidesArr = ydoc.getArray<PptxSlideData>('slides');
      if (
        fromIndex === toIndex ||
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= slidesArr.length ||
        toIndex >= slidesArr.length
      ) {
        return;
      }
      ydoc.transact(() => {
        const moved = cloneValue(slidesArr.get(fromIndex));
        slidesArr.delete(fromIndex, 1);
        slidesArr.insert(toIndex, [moved]);
      }, LOCAL_ORIGIN);
      setActiveIndex(toIndex);
    },
    [editable, ydoc],
  );

  const handleUpdateElement = useCallback(
    (elementId: string, patch: Partial<PptxSlideElement>) => {
      replaceSlideAt(safeActiveIndex, (slide) => ({
        ...slide,
        elements: slide.elements.map((el) =>
          el.id === elementId ? ({ ...el, ...patch } as PptxSlideElement) : el,
        ),
      }));
    },
    [replaceSlideAt, safeActiveIndex],
  );

  const handleInsertElement = useCallback(
    (kind: 'text' | 'list' | PptxShapeKind) => {
      if (!editable || !activeSlide) return;
      const theme = resolveTheme(themeId);
      const nextEl = createDefaultElement(kind, theme, getNextZIndex(activeSlide.elements));
      replaceSlideAt(safeActiveIndex, (slide) => ({
        ...slide,
        elements: [...slide.elements, nextEl],
      }));
      setSelectedElementId(nextEl.id);
      if (kind === 'text') {
        setEditingElementId(nextEl.id);
      }
    },
    [activeSlide, editable, replaceSlideAt, safeActiveIndex, themeId],
  );

  const handleInsertImage = useCallback(
    (payload: { src: string; alt: string }) => {
      if (!editable || !activeSlide) return;
      const nextEl: PptxSlideElement = {
        id: makeId('img'),
        type: 'image',
        src: payload.src,
        alt: payload.alt,
        fit: 'contain',
        x: 260,
        y: 130,
        width: 440,
        height: 280,
        zIndex: getNextZIndex(activeSlide.elements),
      };
      replaceSlideAt(safeActiveIndex, (slide) => ({
        ...slide,
        elements: [...slide.elements, nextEl],
      }));
      setSelectedElementId(nextEl.id);
    },
    [activeSlide, editable, replaceSlideAt, safeActiveIndex],
  );

  const handleDeleteElement = useCallback(
    (elementId: string) => {
      replaceSlideAt(safeActiveIndex, (slide) => ({
        ...slide,
        elements: slide.elements.filter((el) => el.id !== elementId),
      }));
      setSelectedElementId((prev) => (prev === elementId ? null : prev));
      setEditingElementId((prev) => (prev === elementId ? null : prev));
    },
    [replaceSlideAt, safeActiveIndex],
  );

  const handleDuplicateElement = useCallback(
    (elementId: string) => {
      if (!activeSlide) return;
      const target = activeSlide.elements.find((el) => el.id === elementId);
      if (!target) return;
      const copy: PptxSlideElement = {
        ...cloneValue(target),
        id: makeId('el'),
        x: Math.min(900, target.x + 24),
        y: Math.min(480, target.y + 24),
        zIndex: getNextZIndex(activeSlide.elements),
      };
      replaceSlideAt(safeActiveIndex, (slide) => ({
        ...slide,
        elements: [...slide.elements, copy],
      }));
      setSelectedElementId(copy.id);
    },
    [activeSlide, replaceSlideAt, safeActiveIndex],
  );

  const handleArrangeElement = useCallback(
    (elementId: string, dir: 'front' | 'back') => {
      replaceSlideAt(safeActiveIndex, (slide) => {
        if (slide.elements.length <= 1) return slide;
        const zs = slide.elements.map((el) => el.zIndex ?? 1);
        const nextZ = dir === 'front' ? Math.max(...zs) + 1 : Math.max(0, Math.min(...zs) - 1);
        return {
          ...slide,
          elements: slide.elements.map((el) =>
            el.id === elementId ? { ...el, zIndex: nextZ } : el,
          ),
        };
      });
    },
    [replaceSlideAt, safeActiveIndex],
  );

  const handleUpdateSlideBackground = useCallback(
    (color: string) => {
      replaceSlideAt(safeActiveIndex, (slide) => ({ ...slide, background: color }));
    },
    [replaceSlideAt, safeActiveIndex],
  );

  const handleApplyTheme = useCallback(
    (theme: StudioThemePreset, applyAll: boolean) => {
      if (!editable) return;
      const slidesArr = ydoc.getArray<PptxSlideData>('slides');
      const metaMap = ydoc.getMap<unknown>('meta');
      ydoc.transact(() => {
        metaMap.set('themeId', theme.id);
        if (applyAll) {
          const updated = slidesArr.toArray().map((s) => applyThemeToSlide(cloneValue(s), theme));
          slidesArr.delete(0, slidesArr.length);
          slidesArr.insert(0, updated);
        } else if (safeActiveIndex < slidesArr.length) {
          const next = applyThemeToSlide(cloneValue(slidesArr.get(safeActiveIndex)), theme);
          slidesArr.delete(safeActiveIndex, 1);
          slidesArr.insert(safeActiveIndex, [next]);
        }
      }, LOCAL_ORIGIN);
      setThemeId(theme.id);
      showNotice(applyAll ? `Applied ${theme.name} to all slides` : `Applied ${theme.name}`);
    },
    [editable, safeActiveIndex, showNotice, ydoc],
  );

  const handleSwitchLayout = useCallback(
    (layout: SlideLayout) => {
      if (!editable) return;
      replaceSlideAt(safeActiveIndex, (existing) => {
        const template = createSlideFromLayout(layout, themeId, safeActiveIndex + 1);
        return {
          ...template,
          id: existing.id,
          notes: existing.notes,
        };
      });
      setSelectedElementId(null);
      setEditingElementId(null);
    },
    [editable, replaceSlideAt, safeActiveIndex, themeId],
  );

  const handleUpdateNotes = useCallback(
    (value: string) => {
      replaceSlideAt(safeActiveIndex, (slide) => ({ ...slide, notes: value }));
    },
    [replaceSlideAt, safeActiveIndex],
  );

  const handleUndo = useCallback(() => {
    undoManagerRef.current?.undo();
  }, []);

  const handleRedo = useCallback(() => {
    undoManagerRef.current?.redo();
  }, []);

  // -------------------------------------------------------------------------
  // Exports & Imports
  // -------------------------------------------------------------------------

  const handleExportPptx = useCallback(async () => {
    if (slides.length === 0) return;
    try {
      await downloadPptx(slides, documentTitle || 'Presentation', themeId);
      showNotice('Exported .pptx deck');
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'PPTX export failed', 'danger');
    }
  }, [documentTitle, showNotice, slides, themeId]);

  const handleExportJson = useCallback(() => {
    if (slides.length === 0) return;
    downloadJsonBackup(slides, documentTitle || 'Presentation', themeId);
    showNotice('Exported JSON deck backup');
  }, [documentTitle, showNotice, slides, themeId]);

  const handleImportJsonFile = useCallback(
    async (e: ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file || !editable) return;
      try {
        const text = await file.text();
        const imported = parseDeckJson(text);
        const slidesArr = ydoc.getArray<PptxSlideData>('slides');
        const metaMap = ydoc.getMap<unknown>('meta');
        ydoc.transact(() => {
          slidesArr.delete(0, slidesArr.length);
          slidesArr.insert(0, imported.slides);
          if (imported.themeId) {
            metaMap.set('themeId', imported.themeId);
          }
        }, LOCAL_ORIGIN);
        if (imported.themeId) setThemeId(imported.themeId);
        setActiveIndex(0);
        setSelectedElementId(null);
        setEditingElementId(null);
        showNotice(`Imported ${imported.slides.length} slides`);
      } catch (err) {
        showNotice(err instanceof Error ? err.message : 'Failed to import JSON', 'danger');
      }
    },
    [editable, showNotice, ydoc],
  );

  const handleOpenPresent = useCallback(() => {
    if (slides.length > 0) {
      setEditingElementId(null);
      setPresentOpen(true);
    }
  }, [slides.length]);

  // Wire external export ref
  useEffect(() => {
    if (!onExportRef) return;
    onExportRef.current = {
      exportPptx: handleExportPptx,
      presentFullscreen: handleOpenPresent,
    };
    return () => {
      if (onExportRef.current) onExportRef.current = null;
    };
  }, [handleExportPptx, handleOpenPresent, onExportRef]);

  // -------------------------------------------------------------------------
  // Keyboard Shortcuts
  // -------------------------------------------------------------------------

  useEffect(() => {
    if (presentOpen) return;

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isFormControl =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      const mod = e.metaKey || e.ctrlKey;

      if (mod && e.key.toLowerCase() === 'z' && !isFormControl) {
        e.preventDefault();
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
        return;
      }

      if (mod && e.key.toLowerCase() === 'y' && !isFormControl) {
        e.preventDefault();
        handleRedo();
        return;
      }

      if (!editable || isFormControl || editingElementId) return;

      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedElementId) {
        e.preventDefault();
        handleDeleteElement(selectedElementId);
        return;
      }

      if (mod && e.key.toLowerCase() === 'd' && selectedElementId) {
        e.preventDefault();
        handleDuplicateElement(selectedElementId);
        return;
      }

      if (
        selectedElement &&
        (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight')
      ) {
        e.preventDefault();
        const step = e.shiftKey ? 16 : 4;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        handleUpdateElement(selectedElement.id, {
          x: selectedElement.x + dx,
          y: selectedElement.y + dy,
        });
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    editable,
    editingElementId,
    handleDeleteElement,
    handleDuplicateElement,
    handleRedo,
    handleUndo,
    handleUpdateElement,
    presentOpen,
    selectedElement,
    selectedElementId,
  ]);

  // Remote cursors strictly for the currently viewed slide
  const cursorsOnActiveSlide = useMemo(
    () => remoteUsers.filter((u) => u.activeSlideIndex === safeActiveIndex && u.cursor),
    [remoteUsers, safeActiveIndex],
  );

  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden bg-canvas">
      {/* Top Editor Toolbar */}
      <div
        role="toolbar"
        aria-label="Presentation toolbar"
        className="flex h-11 shrink-0 items-center justify-between gap-2 overflow-x-auto border-b border-border bg-surface px-3"
      >
        {/* Left: panel toggle + insert tools */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setShowFilmstrip((v) => !v)}
            title={showFilmstrip ? 'Hide filmstrip' : 'Show filmstrip'}
            aria-label={showFilmstrip ? 'Hide filmstrip' : 'Show filmstrip'}
            aria-pressed={showFilmstrip}
            className={cn(
              'flex h-7 w-7 cursor-pointer items-center justify-center rounded-sm transition-colors',
              showFilmstrip ? 'bg-muted text-ink' : 'text-ink-secondary hover:bg-muted',
            )}
          >
            <PanelLeft className="h-4 w-4" />
          </button>

          {editable ? (
            <>
              <div className="mx-1 h-4 w-px bg-border" />

              <button
                type="button"
                onClick={() => handleInsertElement('text')}
                title="Add text box"
                aria-label="Add text box"
                className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-sm px-2 text-[12px] font-medium text-ink transition-colors hover:bg-muted"
              >
                <Type className="h-3.5 w-3.5 text-ink-secondary" />
                <span className="hidden sm:inline">Text</span>
              </button>

              <div className="relative" ref={shapeMenuRef}>
                <button
                  type="button"
                  onClick={() => setShapeMenuOpen((o) => !o)}
                  aria-expanded={shapeMenuOpen}
                  aria-haspopup="menu"
                  title="Add shape"
                  aria-label="Add shape"
                  className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-sm px-2 text-[12px] font-medium text-ink transition-colors hover:bg-muted"
                >
                  <Shapes className="h-3.5 w-3.5 text-ink-secondary" />
                  <span className="hidden sm:inline">Shape</span>
                  <ChevronDown className="h-3 w-3 text-ink-tertiary" />
                </button>
                {shapeMenuOpen && (
                  <div
                    role="menu"
                    aria-label="Shape options"
                    className="absolute top-full left-0 z-40 mt-1.5 w-40 rounded-md border border-border bg-surface p-1 shadow-md"
                  >
                    {SHAPE_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setShapeMenuOpen(false);
                          handleInsertElement(opt.id);
                        }}
                        className="flex w-full cursor-pointer items-center gap-2 rounded-sm px-2.5 py-1.5 text-left text-[12px] font-medium text-ink transition-colors hover:bg-muted"
                      >
                        <ShapeIcon kind={opt.id} />
                        {opt.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => handleInsertElement('list')}
                title="Add bullet list"
                aria-label="Add bullet list"
                className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-sm px-2 text-[12px] font-medium text-ink transition-colors hover:bg-muted"
              >
                <List className="h-3.5 w-3.5 text-ink-secondary" />
                <span className="hidden sm:inline">List</span>
              </button>

              <button
                type="button"
                onClick={() => setImageModalOpen(true)}
                title="Add image"
                aria-label="Add image"
                className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-sm px-2 text-[12px] font-medium text-ink transition-colors hover:bg-muted"
              >
                <ImagePlus className="h-3.5 w-3.5 text-ink-secondary" />
                <span className="hidden sm:inline">Image</span>
              </button>

              <div className="mx-1 h-4 w-px bg-border" />

              <button
                type="button"
                disabled={!canUndo}
                onClick={handleUndo}
                title="Undo (Cmd/Ctrl+Z)"
                aria-label="Undo"
                className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-sm text-ink-secondary transition-colors hover:bg-muted hover:text-ink disabled:cursor-not-allowed disabled:opacity-35"
              >
                <Undo2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                disabled={!canRedo}
                onClick={handleRedo}
                title="Redo (Cmd/Ctrl+Shift+Z)"
                aria-label="Redo"
                className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-sm text-ink-secondary transition-colors hover:bg-muted hover:text-ink disabled:cursor-not-allowed disabled:opacity-35"
              >
                <Redo2 className="h-3.5 w-3.5" />
              </button>
            </>
          ) : (
            <span className="ml-2 rounded-sm bg-muted px-2 py-0.5 text-[11px] font-medium text-ink-secondary">
              Read-only ({role})
            </span>
          )}
        </div>

        {/* Right: JSON backup, Present, Export .pptx, Inspector toggle */}
        <div className="flex items-center gap-1">
          {editable && (
            <>
              <input
                ref={importInputRef}
                type="file"
                accept="application/json,.json"
                onChange={handleImportJsonFile}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => importInputRef.current?.click()}
                title="Import deck JSON"
                aria-label="Import deck JSON"
                className="hidden h-7 cursor-pointer items-center gap-1 rounded-sm px-2 text-[12px] font-medium text-ink-secondary transition-colors hover:bg-muted hover:text-ink md:inline-flex"
              >
                <Upload className="h-3.5 w-3.5" />
                JSON
              </button>
            </>
          )}

          <button
            type="button"
            onClick={handleExportJson}
            disabled={slides.length === 0}
            title="Export JSON deck backup"
            aria-label="Export JSON deck backup"
            className="hidden h-7 cursor-pointer items-center gap-1 rounded-sm px-2 text-[12px] font-medium text-ink-secondary transition-colors hover:bg-muted hover:text-ink disabled:cursor-not-allowed disabled:opacity-40 lg:inline-flex"
          >
            <FileJson className="h-3.5 w-3.5" />
            Backup
          </button>

          <button
            type="button"
            onClick={() => setShowInspector((v) => !v)}
            title={showInspector ? 'Hide inspector' : 'Show inspector'}
            aria-label={showInspector ? 'Hide inspector' : 'Show inspector'}
            aria-pressed={showInspector}
            className={cn(
              'ml-0.5 flex h-7 w-7 cursor-pointer items-center justify-center rounded-sm transition-colors',
              showInspector ? 'bg-muted text-ink' : 'text-ink-secondary hover:bg-muted',
            )}
          >
            <PanelRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Workspace Body */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {showFilmstrip && (
          <FilmstripPanel
            slides={slides}
            activeIndex={safeActiveIndex}
            editable={editable}
            remoteUsers={remoteUsers}
            onSelectSlide={(idx) => {
              setActiveIndex(idx);
              setSelectedElementId(null);
              setEditingElementId(null);
            }}
            onAddSlide={handleAddSlide}
            onDuplicateSlide={handleDuplicateSlide}
            onDeleteSlide={handleDeleteSlide}
            onMoveSlide={handleMoveSlide}
          />
        )}

        {/* Center column: Stage + Speaker Notes */}
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          {activeSlide ? (
            <>
              <SlideStage
                slide={activeSlide}
                editable={editable}
                selectedElementId={selectedElementId}
                editingElementId={editingElementId}
                onSelectElement={setSelectedElementId}
                onStartEditing={setEditingElementId}
                onUpdateElement={handleUpdateElement}
                onCursorMove={handleCursorMove}
                remoteCursors={cursorsOnActiveSlide}
              />
              <SpeakerNotesDrawer
                notes={activeSlide.notes ?? ''}
                open={notesOpen}
                editable={editable}
                onToggle={() => setNotesOpen((o) => !o)}
                onChange={handleUpdateNotes}
              />
            </>
          ) : (
            <div className="flex flex-1 items-center justify-center p-8 text-[14px] text-ink-secondary">
              {editable ? 'Preparing first slide…' : 'This presentation has no slides yet.'}
            </div>
          )}
        </div>

        {showInspector && activeSlide && (
          <InspectorPanel
            slide={activeSlide}
            selectedElement={selectedElement}
            activeThemeId={themeId}
            editable={editable}
            onUpdateElement={handleUpdateElement}
            onArrangeElement={handleArrangeElement}
            onDuplicateElement={handleDuplicateElement}
            onDeleteElement={handleDeleteElement}
            onUpdateSlideBackground={handleUpdateSlideBackground}
            onApplyTheme={handleApplyTheme}
            onSwitchLayout={handleSwitchLayout}
          />
        )}
      </div>

      {/* Inline status notice (works standalone even without ToastProvider) */}
      {notice && (
        <div
          role="status"
          aria-live="polite"
          className={cn(
            'pointer-events-none absolute bottom-12 left-1/2 z-40 -translate-x-1/2 rounded-md border px-3 py-1.5 text-[12px] font-medium shadow-md',
            notice.tone === 'danger'
              ? 'border-danger/30 bg-danger-soft text-danger'
              : 'border-border bg-surface text-ink',
          )}
        >
          {notice.text}
        </div>
      )}

      {/* Insert Image Modal */}
      <ImageInsertModal
        open={imageModalOpen}
        onClose={() => setImageModalOpen(false)}
        onInsert={handleInsertImage}
      />

      {/* Fullscreen Present Mode */}
      {presentOpen && (
        <PresentMode
          slides={slides}
          initialIndex={safeActiveIndex}
          title={documentTitle || 'Presentation'}
          onExit={() => setPresentOpen(false)}
        />
      )}
    </div>
  );
}

export default PptxEditor;
