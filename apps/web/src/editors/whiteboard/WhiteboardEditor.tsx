import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type WheelEvent as ReactWheelEvent,
} from 'react';
import * as Y from 'yjs';
import {
  ArrowUpRight,
  BringToFront,
  Circle,
  Copy,
  Diamond,
  Eraser,
  Eye,
  Hand,
  Maximize2,
  Minus,
  MousePointer2,
  PenLine,
  Plus,
  Redo2,
  SendToBack,
  Square,
  StickyNote,
  Trash2,
  Type,
  Undo2,
} from 'lucide-react';
import {
  WB_STICKY_COLORS,
  WB_STROKE_COLORS,
  canEdit,
  type WbElement,
  type WbPoint,
  type WbTool,
  type WbViewport,
} from '@collabstudio/shared';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';
import type { BaseEditorProps } from '../types';
import {
  boundsIntersect,
  doesSegmentHitElement,
  downloadWhiteboardPng,
  downloadWhiteboardSvg,
  getCombinedBounds,
  getElementBounds,
  getLineEndpoints,
  pointsToSmoothSvgPath,
  simplifyPoints,
  type Bounds,
} from './geometry';
import './whiteboard.css';

export type WhiteboardEditorProps = BaseEditorProps;

const LOCAL_ORIGIN = 'wb-local';
const MIN_ZOOM = 0.1;
const MAX_ZOOM = 4;

const FILL_SWATCHES = [
  'transparent',
  '#FFFFFF',
  '#EFF6FF',
  '#F0FDFA',
  '#FFF7ED',
  '#FEF2F2',
  ...WB_STICKY_COLORS,
] as const;

const STROKE_WIDTHS = [1, 2, 4, 6] as const;
const FONT_SIZES = [12, 14, 16, 20, 24, 32] as const;

type ResizeHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

interface RemotePresence {
  clientId: number;
  name: string;
  color: string;
  cursor: WbPoint | null;
  selectionIds: string[];
}

type InteractionState =
  | { kind: 'none' }
  | {
      kind: 'pan';
      startScreenX: number;
      startScreenY: number;
      startViewportX: number;
      startViewportY: number;
    }
  | {
      kind: 'move';
      pointerId: number;
      startWorldX: number;
      startWorldY: number;
      originals: Map<string, WbElement>;
      moved: boolean;
    }
  | {
      kind: 'resize';
      handle: ResizeHandle;
      elementId: string;
      startWorldX: number;
      startWorldY: number;
      original: Bounds;
      snapshot: WbElement;
    }
  | {
      kind: 'marquee';
      startWorldX: number;
      startWorldY: number;
      currentWorldX: number;
      currentWorldY: number;
      additive: boolean;
    }
  | {
      kind: 'draw';
      tool: Exclude<WbTool, 'select' | 'hand' | 'eraser'>;
      elementId: string;
      startWorldX: number;
      startWorldY: number;
      points: WbPoint[];
    }
  | {
      kind: 'erase';
      lastWorldX: number;
      lastWorldY: number;
      erasedIds: Set<string>;
    };

const docKeyMap = new WeakMap<Y.Doc, number>();
let nextDocKey = 1;

function getDocIdentityKey(doc: Y.Doc): number {
  let key = docKeyMap.get(doc);
  if (key === undefined) {
    key = nextDocKey++;
    docKeyMap.set(doc, key);
  }
  return key;
}

function generateId(prefix = 'wb'): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function readElements(elementsMap: Y.Map<WbElement>, orderArray: Y.Array<string>): WbElement[] {
  const orderedIds = orderArray.toArray();
  const seen = new Set<string>();
  const result: WbElement[] = [];

  for (const id of orderedIds) {
    const el = elementsMap.get(id);
    if (el && !seen.has(id)) {
      seen.add(id);
      result.push(el);
    }
  }

  // Include any elements present in map but missing from order array (concurrent insert safety)
  elementsMap.forEach((el, id) => {
    if (!seen.has(id)) {
      result.push(el);
    }
  });

  return result;
}

function extractRemotePresence(provider: BaseEditorProps['provider']): RemotePresence[] {
  const states = provider.awareness.getStates();
  const localId = provider.awareness.doc.clientID;
  const list: RemotePresence[] = [];

  states.forEach((rawState, clientId) => {
    if (clientId === localId || !rawState || typeof rawState !== 'object') return;
    const state = rawState as Record<string, unknown>;
    const userObj =
      state.user && typeof state.user === 'object'
        ? (state.user as Record<string, unknown>)
        : null;

    const name =
      (typeof userObj?.name === 'string' && userObj.name) ||
      (typeof state.name === 'string' && state.name) ||
      'Collaborator';
    const color =
      (typeof userObj?.color === 'string' && userObj.color) ||
      (typeof state.color === 'string' && state.color) ||
      '#1D4ED8';

    let cursor: WbPoint | null = null;
    if (
      state.cursor &&
      typeof state.cursor === 'object' &&
      typeof (state.cursor as { x?: unknown }).x === 'number' &&
      typeof (state.cursor as { y?: unknown }).y === 'number'
    ) {
      cursor = {
        x: (state.cursor as { x: number }).x,
        y: (state.cursor as { y: number }).y,
      };
    }

    const selectionIds = Array.isArray(state.selectionIds)
      ? state.selectionIds.filter((s): s is string => typeof s === 'string')
      : [];

    list.push({ clientId, name, color, cursor, selectionIds });
  });

  return list;
}

const TOOL_ITEMS: Array<{
  id: WbTool;
  label: string;
  shortcut: string;
  icon: typeof MousePointer2;
}> = [
  { id: 'select', label: 'Select', shortcut: 'V', icon: MousePointer2 },
  { id: 'hand', label: 'Hand (Pan)', shortcut: 'H', icon: Hand },
  { id: 'pen', label: 'Pen', shortcut: 'P', icon: PenLine },
  { id: 'eraser', label: 'Eraser', shortcut: 'E', icon: Eraser },
  { id: 'rect', label: 'Rectangle', shortcut: 'R', icon: Square },
  { id: 'ellipse', label: 'Ellipse', shortcut: 'O', icon: Circle },
  { id: 'diamond', label: 'Diamond', shortcut: 'D', icon: Diamond },
  { id: 'arrow', label: 'Arrow', shortcut: 'A', icon: ArrowUpRight },
  { id: 'line', label: 'Line', shortcut: 'L', icon: Minus },
  { id: 'sticky', label: 'Sticky Note', shortcut: 'S', icon: StickyNote },
  { id: 'text', label: 'Text', shortcut: 'T', icon: Type },
];

const HANDLE_POSITIONS: Array<{ id: ResizeHandle; cursor: string; xFrac: number; yFrac: number }> = [
  { id: 'nw', cursor: 'nwse-resize', xFrac: 0, yFrac: 0 },
  { id: 'n', cursor: 'ns-resize', xFrac: 0.5, yFrac: 0 },
  { id: 'ne', cursor: 'nesw-resize', xFrac: 1, yFrac: 0 },
  { id: 'e', cursor: 'ew-resize', xFrac: 1, yFrac: 0.5 },
  { id: 'se', cursor: 'nwse-resize', xFrac: 1, yFrac: 1 },
  { id: 's', cursor: 'ns-resize', xFrac: 0.5, yFrac: 1 },
  { id: 'sw', cursor: 'nesw-resize', xFrac: 0, yFrac: 1 },
  { id: 'w', cursor: 'ew-resize', xFrac: 0, yFrac: 0.5 },
];

export function WhiteboardEditor(props: WhiteboardEditorProps) {
  const docKey = getDocIdentityKey(props.ydoc);
  return <WhiteboardEditorInner key={docKey} {...props} />;
}

function WhiteboardEditorInner({
  ydoc,
  provider,
  role,
  documentTitle,
  onExportRef,
}: WhiteboardEditorProps) {
  const editable = canEdit(role);
  const elementsMap = useMemo(() => ydoc.getMap<WbElement>('elements'), [ydoc]);
  const orderArray = useMemo(() => ydoc.getArray<string>('order'), [ydoc]);

  const undoManagerRef = useRef<Y.UndoManager | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const inlineTextareaRef = useRef<HTMLTextAreaElement>(null);
  const editingOpenedAtRef = useRef<number>(0);
  const documentTitleRef = useRef(documentTitle);
  documentTitleRef.current = documentTitle;

  const [elements, setElements] = useState<WbElement[]>(() =>
    readElements(elementsMap, orderArray),
  );
  const [tool, setTool] = useState<WbTool>(editable ? 'select' : 'hand');
  const [spacePressed, setSpacePressed] = useState(false);
  const [viewport, setViewport] = useState<WbViewport>({ x: 0, y: 0, zoom: 1 });
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftElement, setDraftElement] = useState<WbElement | null>(null);
  const [marqueeBounds, setMarqueeBounds] = useState<Bounds | null>(null);
  const [eraserCursor, setEraserCursor] = useState<WbPoint | null>(null);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [remotes, setRemotes] = useState<RemotePresence[]>(() => extractRemotePresence(provider));

  const interactionRef = useRef<InteractionState>({ kind: 'none' });
  const lastCursorBroadcastRef = useRef(0);
  const elementsRef = useRef(elements);
  const viewportRef = useRef(viewport);
  const selectedIdsRef = useRef(selectedIds);
  const draftElementRef = useRef<WbElement | null>(null);
  const hasAutoFitRef = useRef(false);

  elementsRef.current = elements;
  viewportRef.current = viewport;
  selectedIdsRef.current = selectedIds;
  draftElementRef.current = draftElement;

  // Enforce hand tool if role drops to viewer/commenter
  useEffect(() => {
    if (!editable) {
      setTool('hand');
      setSelectedIds([]);
      setEditingId(null);
      setEraserCursor(null);
    }
  }, [editable]);

  // Reliably focus the inline HTML overlay textarea and place caret at end whenever editing starts
  useEffect(() => {
    if (!editingId) return;
    const focusAtEnd = () => {
      const ta = inlineTextareaRef.current;
      if (ta) {
        ta.focus();
        const len = ta.value.length;
        ta.setSelectionRange(len, len);
      }
    };
    focusAtEnd();
    const raf = window.requestAnimationFrame(() => {
      if (inlineTextareaRef.current && document.activeElement !== inlineTextareaRef.current) {
        focusAtEnd();
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [editingId]);

  useEffect(() => {
    if (tool !== 'eraser') {
      setEraserCursor(null);
    }
  }, [tool]);

  // Sync Y.Doc elements/order -> React state
  useEffect(() => {
    const syncState = () => {
      const next = readElements(elementsMap, orderArray);
      setElements(next);
      setSelectedIds((prev) => prev.filter((id) => elementsMap.has(id)));
    };

    syncState();
    elementsMap.observe(syncState);
    orderArray.observe(syncState);

    return () => {
      elementsMap.unobserve(syncState);
      orderArray.unobserve(syncState);
    };
  }, [elementsMap, orderArray]);

  // Manage UndoManager lifecycle inside useEffect so React StrictMode remounts cleanly
  useEffect(() => {
    const um = new Y.UndoManager([elementsMap, orderArray], {
      trackedOrigins: new Set([LOCAL_ORIGIN]),
      captureTimeout: 350,
    });
    undoManagerRef.current = um;

    const updateStack = () => {
      setCanUndo(um.undoStack.length > 0);
      setCanRedo(um.redoStack.length > 0);
    };
    updateStack();
    um.on('stack-item-added', updateStack);
    um.on('stack-item-popped', updateStack);
    um.on('stack-cleared', updateStack);

    return () => {
      um.off('stack-item-added', updateStack);
      um.off('stack-item-popped', updateStack);
      um.off('stack-cleared', updateStack);
      um.destroy();
      if (undoManagerRef.current === um) undoManagerRef.current = null;
    };
  }, [elementsMap, orderArray]);

  // Sync remote collaborators' presence (cursors + selections)
  useEffect(() => {
    const handleAwareness = () => {
      setRemotes(extractRemotePresence(provider));
    };
    handleAwareness();
    provider.awareness.on('change', handleAwareness);
    return () => {
      provider.awareness.off('change', handleAwareness);
    };
  }, [provider]);

  // Broadcast local selectionIds via awareness
  useEffect(() => {
    provider.awareness.setLocalStateField('selectionIds', selectedIds);
  }, [provider, selectedIds]);

  // Clear local cursor on unmount
  useEffect(() => {
    return () => {
      provider.awareness.setLocalStateField('cursor', null);
      provider.awareness.setLocalStateField('selectionIds', []);
    };
  }, [provider]);

  // Export handle registration
  useEffect(() => {
    if (!onExportRef) return;
    onExportRef.current = {
      exportSvg: () => downloadWhiteboardSvg(elementsRef.current, documentTitleRef.current),
      exportPng: () => downloadWhiteboardPng(elementsRef.current, documentTitleRef.current),
    };
    return () => {
      if (onExportRef) onExportRef.current = null;
    };
  }, [onExportRef]);

  const fitToContent = useCallback(() => {
    const container = containerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const bounds = getCombinedBounds(elementsRef.current);
    if (!bounds || rect.width < 40 || rect.height < 40) {
      setViewport({ x: 0, y: 0, zoom: 1 });
      return;
    }

    const padding = 80;
    const scaleX = (rect.width - padding * 2) / bounds.width;
    const scaleY = (rect.height - padding * 2) / bounds.height;
    const zoom = clamp(Math.min(scaleX, scaleY, 1.25), MIN_ZOOM, MAX_ZOOM);
    const x = rect.width / 2 - (bounds.x + bounds.width / 2) * zoom;
    const y = rect.height / 2 - (bounds.y + bounds.height / 2) * zoom;
    setViewport({ x, y, zoom });
  }, []);

  // Auto-fit once when seeded elements first appear
  useEffect(() => {
    if (!hasAutoFitRef.current && elements.length > 0) {
      hasAutoFitRef.current = true;
      fitToContent();
    }
  }, [elements.length, fitToContent]);

  const screenToWorld = useCallback((clientX: number, clientY: number): WbPoint => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    const vp = viewportRef.current;
    return {
      x: (clientX - rect.left - vp.x) / vp.zoom,
      y: (clientY - rect.top - vp.y) / vp.zoom,
    };
  }, []);

  const broadcastCursorThrottled = useCallback(
    (pt: WbPoint | null) => {
      const now = performance.now();
      if (pt !== null && now - lastCursorBroadcastRef.current < 33) return;
      lastCursorBroadcastRef.current = now;
      provider.awareness.setLocalStateField('cursor', pt);
    },
    [provider],
  );

  // Mutation helpers wrapped in LOCAL_ORIGIN transaction
  const commitElement = useCallback(
    (el: WbElement, appendToOrder = false) => {
      if (!editable) return;
      hasAutoFitRef.current = true;
      ydoc.transact(() => {
        elementsMap.set(el.id, el);
        if (appendToOrder && !orderArray.toArray().includes(el.id)) {
          orderArray.push([el.id]);
        }
      }, LOCAL_ORIGIN);
    },
    [editable, ydoc, elementsMap, orderArray],
  );

  const updateSelectedElements = useCallback(
    (updater: (el: WbElement) => WbElement) => {
      if (!editable || selectedIdsRef.current.length === 0) return;
      ydoc.transact(() => {
        const now = Date.now();
        for (const id of selectedIdsRef.current) {
          const existing = elementsMap.get(id);
          if (!existing) continue;
          elementsMap.set(id, { ...updater(existing), updatedAt: now });
        }
      }, LOCAL_ORIGIN);
    },
    [editable, ydoc, elementsMap],
  );

  const deleteSelected = useCallback(() => {
    if (!editable || selectedIdsRef.current.length === 0) return;
    const toDelete = new Set(selectedIdsRef.current);
    ydoc.transact(() => {
      for (const id of toDelete) {
        elementsMap.delete(id);
      }
      const order = orderArray.toArray();
      for (let i = order.length - 1; i >= 0; i--) {
        if (toDelete.has(order[i])) {
          orderArray.delete(i, 1);
        }
      }
    }, LOCAL_ORIGIN);
    setSelectedIds([]);
    setEditingId(null);
  }, [editable, ydoc, elementsMap, orderArray]);

  const duplicateSelected = useCallback(() => {
    if (!editable || selectedIdsRef.current.length === 0) return;
    const newIds: string[] = [];
    const now = Date.now();
    ydoc.transact(() => {
      for (const id of selectedIdsRef.current) {
        const el = elementsMap.get(id);
        if (!el) continue;
        const copyId = generateId(el.type);
        const clone: WbElement = {
          ...el,
          id: copyId,
          x: el.x + 24,
          y: el.y + 24,
          points: el.points ? el.points.map((p) => ({ ...p })) : undefined,
          updatedAt: now,
        };
        elementsMap.set(copyId, clone);
        orderArray.push([copyId]);
        newIds.push(copyId);
      }
    }, LOCAL_ORIGIN);
    setSelectedIds(newIds);
  }, [editable, ydoc, elementsMap, orderArray]);

  const bringToFront = useCallback(() => {
    if (!editable || selectedIdsRef.current.length === 0) return;
    const selectedSet = new Set(selectedIdsRef.current);
    ydoc.transact(() => {
      const current = orderArray.toArray();
      const kept = current.filter((id) => !selectedSet.has(id));
      const moved = current.filter((id) => selectedSet.has(id));
      orderArray.delete(0, orderArray.length);
      orderArray.insert(0, kept.concat(moved));
    }, LOCAL_ORIGIN);
  }, [editable, ydoc, orderArray]);

  const sendToBack = useCallback(() => {
    if (!editable || selectedIdsRef.current.length === 0) return;
    const selectedSet = new Set(selectedIdsRef.current);
    ydoc.transact(() => {
      const current = orderArray.toArray();
      const moved = current.filter((id) => selectedSet.has(id));
      const kept = current.filter((id) => !selectedSet.has(id));
      orderArray.delete(0, orderArray.length);
      orderArray.insert(0, moved.concat(kept));
    }, LOCAL_ORIGIN);
  }, [editable, ydoc, orderArray]);

  // Keyboard shortcuts
  useEffect(() => {
    const isTypingInInput = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || target.isContentEditable;
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (isTypingInInput(e.target)) return;

      if (e.code === 'Space' && !e.repeat) {
        e.preventDefault();
        setSpacePressed(true);
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        if (!editable) return;
        e.preventDefault();
        if (e.shiftKey) {
          undoManagerRef.current?.redo();
        } else {
          undoManagerRef.current?.undo();
        }
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        if (!editable) return;
        e.preventDefault();
        undoManagerRef.current?.redo();
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'd') {
        if (!editable) return;
        e.preventDefault();
        duplicateSelected();
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'a') {
        if (!editable) return;
        e.preventDefault();
        setSelectedIds(elementsRef.current.map((el) => el.id));
        return;
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (!editable || selectedIdsRef.current.length === 0) return;
        e.preventDefault();
        deleteSelected();
        return;
      }

      if (e.key === 'Enter' && editable && selectedIdsRef.current.length === 1) {
        const targetEl = elementsRef.current.find((el) => el.id === selectedIdsRef.current[0]);
        if (
          targetEl &&
          targetEl.type !== 'pen' &&
          targetEl.type !== 'line' &&
          targetEl.type !== 'arrow'
        ) {
          e.preventDefault();
          editingOpenedAtRef.current = performance.now();
          setEditingId(targetEl.id);
          return;
        }
      }

      if (e.key === 'Escape') {
        setSelectedIds([]);
        setEditingId(null);
        if (editable) setTool('select');
        return;
      }

      if (!editable || e.metaKey || e.ctrlKey || e.altKey) return;

      const keyMap: Record<string, WbTool> = {
        v: 'select',
        h: 'hand',
        p: 'pen',
        e: 'eraser',
        r: 'rect',
        o: 'ellipse',
        d: 'diamond',
        a: 'arrow',
        l: 'line',
        s: 'sticky',
        t: 'text',
      };
      const mapped = keyMap[e.key.toLowerCase()];
      if (mapped) {
        e.preventDefault();
        setTool(mapped);
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        setSpacePressed(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, [editable, duplicateSelected, deleteSelected]);

  const zoomAt = useCallback((factor: number, clientX?: number, clientY?: number) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const anchorX = clientX !== undefined ? clientX - rect.left : rect.width / 2;
    const anchorY = clientY !== undefined ? clientY - rect.top : rect.height / 2;

    setViewport((prev) => {
      const nextZoom = clamp(prev.zoom * factor, MIN_ZOOM, MAX_ZOOM);
      const ratio = nextZoom / prev.zoom;
      return {
        zoom: nextZoom,
        x: anchorX - (anchorX - prev.x) * ratio,
        y: anchorY - (anchorY - prev.y) * ratio,
      };
    });
  }, []);

  const handleWheel = useCallback(
    (e: ReactWheelEvent<SVGSVGElement>) => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) {
        const factor = e.deltaY < 0 ? 1.1 : 0.91;
        zoomAt(factor, e.clientX, e.clientY);
      } else {
        setViewport((prev) => ({
          ...prev,
          x: prev.x - e.deltaX,
          y: prev.y - e.deltaY,
        }));
      }
    },
    [zoomAt],
  );

  const activeTool = spacePressed || !editable ? 'hand' : tool;

  const eraseAlongSegment = useCallback(
    (from: WbPoint, to: WbPoint, alreadyErased: Set<string>) => {
      if (!editable) return;
      const radius = 12 / viewportRef.current.zoom;
      const hitIds: string[] = [];
      for (const el of elementsRef.current) {
        if (alreadyErased.has(el.id)) continue;
        if (doesSegmentHitElement(from, to, el, radius)) {
          hitIds.push(el.id);
          alreadyErased.add(el.id);
        }
      }
      if (hitIds.length === 0) return;

      const hitSet = new Set(hitIds);
      ydoc.transact(() => {
        for (const id of hitIds) {
          elementsMap.delete(id);
        }
        const remaining = orderArray.toArray().filter((id) => !hitSet.has(id));
        orderArray.delete(0, orderArray.length);
        if (remaining.length > 0) {
          orderArray.insert(0, remaining);
        }
      }, LOCAL_ORIGIN);

      setSelectedIds((prev) => prev.filter((id) => !hitSet.has(id)));
      setEditingId((prev) => (prev && hitSet.has(prev) ? null : prev));
    },
    [editable, ydoc, elementsMap, orderArray],
  );

  const handleCanvasPointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (editingId) {
      setEditingId(null);
    }

    // Middle mouse button or hand tool -> pan
    if (e.button === 1 || activeTool === 'hand') {
      e.currentTarget.setPointerCapture(e.pointerId);
      interactionRef.current = {
        kind: 'pan',
        startScreenX: e.clientX,
        startScreenY: e.clientY,
        startViewportX: viewport.x,
        startViewportY: viewport.y,
      };
      return;
    }

    if (e.button !== 0 || !editable) return;

    const world = screenToWorld(e.clientX, e.clientY);

    if (activeTool === 'eraser') {
      e.currentTarget.setPointerCapture(e.pointerId);
      const erasedIds = new Set<string>();
      interactionRef.current = {
        kind: 'erase',
        lastWorldX: world.x,
        lastWorldY: world.y,
        erasedIds,
      };
      setEraserCursor(world);
      eraseAlongSegment(world, world, erasedIds);
      return;
    }

    if (activeTool === 'select') {
      // Clicked empty canvas -> marquee selection
      if (!e.shiftKey) {
        setSelectedIds([]);
      }
      e.currentTarget.setPointerCapture(e.pointerId);
      interactionRef.current = {
        kind: 'marquee',
        startWorldX: world.x,
        startWorldY: world.y,
        currentWorldX: world.x,
        currentWorldY: world.y,
        additive: e.shiftKey,
      };
      return;
    }

    if (activeTool === 'sticky') {
      e.preventDefault();
      const id = generateId('sticky');
      const el: WbElement = {
        id,
        type: 'sticky',
        x: world.x - 100,
        y: world.y - 75,
        width: 200,
        height: 150,
        stroke: '#B45309',
        fill: WB_STICKY_COLORS[0],
        strokeWidth: 1,
        opacity: 1,
        fontSize: 15,
        text: '',
        updatedAt: Date.now(),
      };
      commitElement(el, true);
      setSelectedIds([id]);
      editingOpenedAtRef.current = performance.now();
      setEditingId(id);
      setTool('select');
      return;
    }

    if (activeTool === 'text') {
      e.preventDefault();
      const id = generateId('text');
      const el: WbElement = {
        id,
        type: 'text',
        x: world.x,
        y: world.y - 12,
        width: 220,
        height: 44,
        stroke: '#0F172A',
        fill: 'transparent',
        strokeWidth: 0,
        opacity: 1,
        fontSize: 18,
        text: '',
        updatedAt: Date.now(),
      };
      commitElement(el, true);
      setSelectedIds([id]);
      editingOpenedAtRef.current = performance.now();
      setEditingId(id);
      setTool('select');
      return;
    }

    // Begin drawing shape / line / arrow / pen
    e.currentTarget.setPointerCapture(e.pointerId);
    const id = generateId(activeTool);
    interactionRef.current = {
      kind: 'draw',
      tool: activeTool,
      elementId: id,
      startWorldX: world.x,
      startWorldY: world.y,
      points: [{ x: 0, y: 0 }],
    };

    const initialDraft: WbElement = {
      id,
      type: activeTool,
      x: world.x,
      y: world.y,
      width: 0,
      height: 0,
      stroke: '#0F172A',
      fill:
        activeTool === 'rect' || activeTool === 'ellipse' || activeTool === 'diamond'
          ? '#FFFFFF'
          : 'transparent',
      strokeWidth: 2,
      opacity: 1,
      fontSize: 15,
      points: activeTool === 'pen' || activeTool === 'line' || activeTool === 'arrow' ? [{ x: 0, y: 0 }] : undefined,
      updatedAt: Date.now(),
    };
    draftElementRef.current = initialDraft;
    setDraftElement(initialDraft);
  };

    const handleElementPointerDown = (e: ReactPointerEvent<SVGGElement>, el: WbElement) => {
    if (activeTool === 'hand' || e.button === 1 || !editable) return;
    if (activeTool !== 'select') return;

    e.stopPropagation();

    // Double-click on editable text/sticky/shape opens inline editor immediately without starting drag
    if (
      e.detail >= 2 &&
      el.type !== 'pen' &&
      el.type !== 'line' &&
      el.type !== 'arrow' &&
      el.type !== 'image'
    ) {
      e.preventDefault();
      setSelectedIds([el.id]);
      editingOpenedAtRef.current = performance.now();
      setEditingId(el.id);
      interactionRef.current = { kind: 'none' };
      return;
    }

    const world = screenToWorld(e.clientX, e.clientY);
    let nextSelected: string[];

    if (e.shiftKey) {
      nextSelected = selectedIds.includes(el.id)
        ? selectedIds.filter((id) => id !== el.id)
        : [...selectedIds, el.id];
    } else if (selectedIds.includes(el.id)) {
      nextSelected = selectedIds;
    } else {
      nextSelected = [el.id];
    }

    setSelectedIds(nextSelected);

    const originals = new Map<string, WbElement>();
    for (const id of nextSelected) {
      const found = elementsMap.get(id);
      if (found) originals.set(id, { ...found, points: found.points?.map((p) => ({ ...p })) });
    }

    interactionRef.current = {
      kind: 'move',
      pointerId: e.pointerId,
      startWorldX: world.x,
      startWorldY: world.y,
      originals,
      moved: false,
    };
  };

  const handleResizeHandlePointerDown = (
    e: ReactPointerEvent<SVGRectElement>,
    el: WbElement,
    handle: ResizeHandle,
  ) => {
    e.stopPropagation();
    if (!editable) return;
    const world = screenToWorld(e.clientX, e.clientY);
    const svg = e.currentTarget.ownerSVGElement;
    if (svg) svg.setPointerCapture(e.pointerId);

    interactionRef.current = {
      kind: 'resize',
      handle,
      elementId: el.id,
      startWorldX: world.x,
      startWorldY: world.y,
      original: getElementBounds(el),
      snapshot: { ...el },
    };
  };

  const handlePointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    const world = screenToWorld(e.clientX, e.clientY);
    broadcastCursorThrottled(world);

    if (activeTool === 'eraser') {
      setEraserCursor(world);
    }

    const state = interactionRef.current;
    if (state.kind === 'none') return;

    if (state.kind === 'erase') {
      eraseAlongSegment({ x: state.lastWorldX, y: state.lastWorldY }, world, state.erasedIds);
      state.lastWorldX = world.x;
      state.lastWorldY = world.y;
      return;
    }

    if (state.kind === 'pan') {
      setViewport((prev) => ({
        ...prev,
        x: state.startViewportX + (e.clientX - state.startScreenX),
        y: state.startViewportY + (e.clientY - state.startScreenY),
      }));
      return;
    }

    if (state.kind === 'marquee') {
      state.currentWorldX = world.x;
      state.currentWorldY = world.y;
      const x = Math.min(state.startWorldX, world.x);
      const y = Math.min(state.startWorldY, world.y);
      const width = Math.abs(world.x - state.startWorldX);
      const height = Math.abs(world.y - state.startWorldY);
      setMarqueeBounds({ x, y, width, height });
      return;
    }

    if (state.kind === 'move') {
      const dx = world.x - state.startWorldX;
      const dy = world.y - state.startWorldY;
      if (!state.moved) {
        if (Math.hypot(dx, dy) < 3) return;
        state.moved = true;
        try {
          e.currentTarget.setPointerCapture(state.pointerId);
        } catch {
          // Pointer may already be released
        }
      }

      ydoc.transact(() => {
        const now = Date.now();
        state.originals.forEach((orig, id) => {
          elementsMap.set(id, {
            ...orig,
            x: orig.x + dx,
            y: orig.y + dy,
            updatedAt: now,
          });
        });
      }, LOCAL_ORIGIN);
      return;
    }

    if (state.kind === 'resize') {
      const dx = world.x - state.startWorldX;
      const dy = world.y - state.startWorldY;
      let { x, y, width, height } = state.original;
      const h = state.handle;

      if (h.includes('e')) width = Math.max(24, state.original.width + dx);
      if (h.includes('s')) height = Math.max(24, state.original.height + dy);
      if (h.includes('w')) {
        const nextW = Math.max(24, state.original.width - dx);
        x = state.original.x + (state.original.width - nextW);
        width = nextW;
      }
      if (h.includes('n')) {
        const nextH = Math.max(24, state.original.height - dy);
        y = state.original.y + (state.original.height - nextH);
        height = nextH;
      }

      commitElement({
        ...state.snapshot,
        x,
        y,
        width,
        height,
        updatedAt: Date.now(),
      });
      return;
    }

    if (state.kind === 'draw') {
      const relX = world.x - state.startWorldX;
      const relY = world.y - state.startWorldY;
      const cur = draftElementRef.current;
      if (!cur) return;

      if (state.tool === 'pen') {
        const prev = state.points[state.points.length - 1];
        if (!prev || Math.hypot(relX - prev.x, relY - prev.y) >= 2.2) {
          state.points.push({ x: relX, y: relY });
          const next = {
            ...cur,
            points: state.points.slice(),
            width: relX,
            height: relY,
          };
          draftElementRef.current = next;
          setDraftElement(next);
        }
        return;
      }

      if (state.tool === 'line' || state.tool === 'arrow') {
        const next = {
          ...cur,
          width: relX,
          height: relY,
          points: [
            { x: 0, y: 0 },
            { x: relX, y: relY },
          ],
        };
        draftElementRef.current = next;
        setDraftElement(next);
        return;
      }

      const x = Math.min(state.startWorldX, world.x);
      const y = Math.min(state.startWorldY, world.y);
      const width = Math.abs(world.x - state.startWorldX);
      const height = Math.abs(world.y - state.startWorldY);
      const next = { ...cur, x, y, width, height };
      draftElementRef.current = next;
      setDraftElement(next);
    }
  };

  const handlePointerUp = () => {
    const state = interactionRef.current;
    interactionRef.current = { kind: 'none' };

    if (state.kind === 'marquee') {
      const box: Bounds = {
        x: Math.min(state.startWorldX, state.currentWorldX),
        y: Math.min(state.startWorldY, state.currentWorldY),
        width: Math.abs(state.currentWorldX - state.startWorldX),
        height: Math.abs(state.currentWorldY - state.startWorldY),
      };
      setMarqueeBounds(null);
      if (box.width > 4 || box.height > 4) {
        const hits = elementsRef.current
          .filter((el) => boundsIntersect(box, getElementBounds(el)))
          .map((el) => el.id);
        setSelectedIds((prev) => (state.additive ? Array.from(new Set([...prev, ...hits])) : hits));
      }
      return;
    }

    if (state.kind === 'draw') {
      const activeDraft = draftElementRef.current;
      if (!activeDraft) return;
      let finalEl: WbElement | null = null;
      if (state.tool === 'pen') {
        if (state.points.length >= 2) {
          const simplified = simplifyPoints(state.points, 1.5);
          finalEl = { ...activeDraft, points: simplified, updatedAt: Date.now() };
        }
      } else if (state.tool === 'line' || state.tool === 'arrow') {
        if (Math.hypot(activeDraft.width, activeDraft.height) >= 8) {
          finalEl = { ...activeDraft, updatedAt: Date.now() };
        }
      } else {
        const width = activeDraft.width < 12 ? 140 : activeDraft.width;
        const height = activeDraft.height < 12 ? 84 : activeDraft.height;
        finalEl = { ...activeDraft, width, height, updatedAt: Date.now() };
      }

      draftElementRef.current = null;
      setDraftElement(null);
      if (finalEl) {
        commitElement(finalEl, true);
        if (state.tool !== 'pen') {
          setSelectedIds([finalEl.id]);
          setTool('select');
        }
      }
    }
  };

  const handlePointerLeave = () => {
    broadcastCursorThrottled(null);
    setEraserCursor(null);
  };

  const selectedElements = useMemo(
    () => elements.filter((el) => selectedIds.includes(el.id)),
    [elements, selectedIds],
  );
  const primarySelected = selectedElements.length === 1 ? selectedElements[0] : null;
  const singleResizable =
    editable &&
    primarySelected !== null &&
    primarySelected.type !== 'pen' &&
    primarySelected.type !== 'line' &&
    primarySelected.type !== 'arrow';

  const supportsTextProps = selectedElements.some(
    (el) =>
      el.type === 'text' ||
      el.type === 'sticky' ||
      el.type === 'rect' ||
      el.type === 'ellipse' ||
      el.type === 'diamond',
  );

  // Build map of elementId -> remote collaborator picking it
  const remoteSelectionMap = useMemo(() => {
    const map = new Map<string, { color: string; name: string }>();
    for (const remote of remotes) {
      for (const id of remote.selectionIds) {
        if (!map.has(id)) {
          map.set(id, { color: remote.color, name: remote.name });
        }
      }
    }
    return map;
  }, [remotes]);

  const gridSpacing = 24 * viewport.zoom;
  const gridOffsetX = ((viewport.x % gridSpacing) + gridSpacing) % gridSpacing;
  const gridOffsetY = ((viewport.y % gridSpacing) + gridSpacing) % gridSpacing;
  const dotRadius = clamp(1.1 * Math.sqrt(viewport.zoom), 0.7, 1.8);

  const canvasCursorClass =
    interactionRef.current.kind === 'pan'
      ? 'wb-cursor-grabbing'
      : activeTool === 'hand'
        ? 'wb-cursor-grab'
        : activeTool === 'select'
          ? 'wb-cursor-default'
          : 'wb-cursor-crosshair';

  const renderElement = (el: WbElement, isDraft = false) => {
    const opacity = el.opacity ?? 1;
    const stroke = el.stroke || '#0F172A';
    const fill = el.fill || 'transparent';
    const strokeWidth = el.strokeWidth ?? 2;
    const fontSize = el.fontSize ?? 15;
    const isEditing = !isDraft && editingId === el.id;

    const handleDoubleClick = (e: React.MouseEvent<SVGGElement>) => {
      if (!editable || isDraft) return;
      if (el.type === 'pen' || el.type === 'line' || el.type === 'arrow') return;
      e.preventDefault();
      e.stopPropagation();
      setSelectedIds([el.id]);
      editingOpenedAtRef.current = performance.now();
      setEditingId(el.id);
    };

    const commonProps = {
      onPointerDown: isDraft ? undefined : (e: ReactPointerEvent<SVGGElement>) => handleElementPointerDown(e, el),
      onDoubleClick: handleDoubleClick,
      style: { cursor: activeTool === 'select' && editable ? 'move' : undefined },
      opacity,
    };

    if (el.type === 'rect') {
      const b = getElementBounds(el);
      return (
        <g key={el.id} {...commonProps}>
          <rect
            x={b.x}
            y={b.y}
            width={b.width}
            height={b.height}
            rx={8}
            fill={fill}
            stroke={stroke}
            strokeWidth={strokeWidth}
          />
          {el.text && !isEditing && (
            <foreignObject x={b.x + 8} y={b.y + 8} width={Math.max(1, b.width - 16)} height={Math.max(1, b.height - 16)} pointerEvents="none">
              <div
                style={{
                  width: '100%',
                  height: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  textAlign: 'center',
                  fontSize,
                  fontWeight: 500,
                  lineHeight: 1.35,
                  color: '#0F172A',
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word',
                }}
              >
                {el.text}
              </div>
            </foreignObject>
          )}
        </g>
      );
    }

    if (el.type === 'ellipse') {
      const b = getElementBounds(el);
      return (
        <g key={el.id} {...commonProps}>
          <ellipse
            cx={b.x + b.width / 2}
            cy={b.y + b.height / 2}
            rx={b.width / 2}
            ry={b.height / 2}
            fill={fill}
            stroke={stroke}
            strokeWidth={strokeWidth}
          />
          {el.text && !isEditing && (
            <foreignObject
              x={b.x + b.width * 0.14}
              y={b.y + b.height * 0.14}
              width={Math.max(1, b.width * 0.72)}
              height={Math.max(1, b.height * 0.72)}
              pointerEvents="none"
            >
              <div
                style={{
                  width: '100%',
                  height: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  textAlign: 'center',
                  fontSize,
                  fontWeight: 500,
                  lineHeight: 1.35,
                  color: '#0F172A',
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word',
                }}
              >
                {el.text}
              </div>
            </foreignObject>
          )}
        </g>
      );
    }

    if (el.type === 'diamond') {
      const b = getElementBounds(el);
      const cx = b.x + b.width / 2;
      const cy = b.y + b.height / 2;
      const pts = `${cx},${b.y} ${b.x + b.width},${cy} ${cx},${b.y + b.height} ${b.x},${cy}`;
      return (
        <g key={el.id} {...commonProps}>
          <polygon points={pts} fill={fill} stroke={stroke} strokeWidth={strokeWidth} strokeLinejoin="round" />
          {el.text && !isEditing && (
            <foreignObject
              x={b.x + b.width * 0.2}
              y={b.y + b.height * 0.2}
              width={Math.max(1, b.width * 0.6)}
              height={Math.max(1, b.height * 0.6)}
              pointerEvents="none"
            >
              <div
                style={{
                  width: '100%',
                  height: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  textAlign: 'center',
                  fontSize,
                  fontWeight: 500,
                  lineHeight: 1.3,
                  color: '#0F172A',
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word',
                }}
              >
                {el.text}
              </div>
            </foreignObject>
          )}
        </g>
      );
    }

    if (el.type === 'line') {
      const { start, end } = getLineEndpoints(el);
      return (
        <g key={el.id} {...commonProps}>
          <line
            x1={start.x}
            y1={start.y}
            x2={end.x}
            y2={end.y}
            stroke="transparent"
            strokeWidth={Math.max(12, strokeWidth + 8)}
          />
          <line
            x1={start.x}
            y1={start.y}
            x2={end.x}
            y2={end.y}
            stroke={stroke}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
          />
        </g>
      );
    }

    if (el.type === 'arrow') {
      const { start, end } = getLineEndpoints(el);
      const angle = Math.atan2(end.y - start.y, end.x - start.x);
      const headLen = Math.max(10, strokeWidth * 4.5);
      const p1x = end.x - headLen * Math.cos(angle - Math.PI / 6);
      const p1y = end.y - headLen * Math.sin(angle - Math.PI / 6);
      const p2x = end.x - headLen * Math.cos(angle + Math.PI / 6);
      const p2y = end.y - headLen * Math.sin(angle + Math.PI / 6);
      return (
        <g key={el.id} {...commonProps}>
          <line
            x1={start.x}
            y1={start.y}
            x2={end.x}
            y2={end.y}
            stroke="transparent"
            strokeWidth={Math.max(12, strokeWidth + 8)}
          />
          <line
            x1={start.x}
            y1={start.y}
            x2={end.x}
            y2={end.y}
            stroke={stroke}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
          />
          <polyline
            points={`${p1x.toFixed(1)},${p1y.toFixed(1)} ${end.x.toFixed(1)},${end.y.toFixed(1)} ${p2x.toFixed(1)},${p2y.toFixed(1)}`}
            fill="none"
            stroke={stroke}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      );
    }

    if (el.type === 'pen') {
      const worldPts = (el.points ?? []).map((p) => ({ x: el.x + p.x, y: el.y + p.y }));
      const d = pointsToSmoothSvgPath(worldPts);
      return (
        <g key={el.id} {...commonProps}>
          <path d={d} fill="none" stroke="transparent" strokeWidth={Math.max(12, strokeWidth + 8)} />
          <path
            d={d}
            fill="none"
            stroke={stroke}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      );
    }

    if (el.type === 'sticky') {
      const b = getElementBounds(el);
      return (
        <g key={el.id} {...commonProps}>
          <rect
            x={b.x}
            y={b.y}
            width={b.width}
            height={b.height}
            rx={8}
            fill={fill === 'transparent' ? WB_STICKY_COLORS[0] : fill}
            stroke={stroke}
            strokeWidth={Math.max(1, strokeWidth)}
          />
          {!isEditing && (
            <foreignObject x={b.x + 12} y={b.y + 12} width={Math.max(1, b.width - 24)} height={Math.max(1, b.height - 24)} pointerEvents="none">
              <div
                style={{
                  width: '100%',
                  height: '100%',
                  fontSize,
                  lineHeight: 1.4,
                  color: '#0F172A',
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word',
                }}
              >
                {el.text || (editable ? 'Double-click to edit' : '')}
              </div>
            </foreignObject>
          )}
        </g>
      );
    }

    if (el.type === 'image') {
      const b = getElementBounds(el);
      return (
        <g key={el.id} {...commonProps}>
          <rect
            x={b.x}
            y={b.y}
            width={b.width}
            height={b.height}
            rx={6}
            fill="#F8FAFC"
            stroke="#CBD5E1"
            strokeWidth={1}
          />
          {el.src && (
            <image
              x={b.x}
              y={b.y}
              width={b.width}
              height={b.height}
              href={el.src}
              preserveAspectRatio="xMidYMid meet"
              pointerEvents="none"
            />
          )}
        </g>
      );
    }

    // text
    const b = getElementBounds(el);
    return (
      <g key={el.id} {...commonProps}>
        <rect x={b.x - 4} y={b.y - 4} width={b.width + 8} height={b.height + 8} fill="transparent" />
        {!isEditing && (
          <foreignObject x={b.x} y={b.y} width={Math.max(40, b.width)} height={Math.max(24, b.height)} pointerEvents="none">
            <div
              style={{
                width: '100%',
                height: '100%',
                fontSize,
                fontWeight: 500,
                lineHeight: 1.35,
                color: stroke,
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
              }}
            >
              {el.text || (editable ? 'Double-click to edit' : '')}
            </div>
          </foreignObject>
        )}
      </g>
    );
  };

  const insertImageFile = useCallback(
    async (file: File, clientX?: number, clientY?: number) => {
      if (!editable || !file.type.startsWith('image/')) return;
      try {
        const uploaded = await api.uploadMedia(file);
        const dims = await new Promise<{ w: number; h: number }>((resolve) => {
          const img = new Image();
          img.onload = () => {
            const maxDim = 360;
            const ratio = Math.min(1, maxDim / Math.max(img.naturalWidth || 320, img.naturalHeight || 240));
            resolve({
              w: Math.max(120, Math.round((img.naturalWidth || 320) * ratio)),
              h: Math.max(90, Math.round((img.naturalHeight || 240) * ratio)),
            });
          };
          img.onerror = () => resolve({ w: 320, h: 220 });
          img.src = uploaded.url;
        });

        let worldPos: WbPoint;
        if (clientX !== undefined && clientY !== undefined) {
          worldPos = screenToWorld(clientX, clientY);
        } else {
          const rect = containerRef.current?.getBoundingClientRect();
          const cx = rect ? rect.left + rect.width / 2 : 400;
          const cy = rect ? rect.top + rect.height / 2 : 300;
          worldPos = screenToWorld(cx, cy);
        }

        const id = generateId('image');
        commitElement(
          {
            id,
            type: 'image',
            x: worldPos.x - dims.w / 2,
            y: worldPos.y - dims.h / 2,
            width: dims.w,
            height: dims.h,
            stroke: '#CBD5E1',
            fill: '#FFFFFF',
            strokeWidth: 1,
            opacity: 1,
            src: uploaded.url,
            text: file.name,
            updatedAt: Date.now(),
          },
          true,
        );
        setSelectedIds([id]);
        setTool('select');
      } catch {
        // Ignore rejected upload
      }
    },
    [commitElement, editable, screenToWorld],
  );

  // Paste image onto whiteboard from clipboard
  useEffect(() => {
    if (!editable) return;
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      const items = Array.from(e.clipboardData?.items ?? []);
      const imgItem = items.find((it) => it.type.startsWith('image/'));
      if (!imgItem) return;
      const file = imgItem.getAsFile();
      if (!file) return;
      e.preventDefault();
      void insertImageFile(file);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [editable, insertImageFile]);

  const editingElement = editingId ? elements.find((el) => el.id === editingId) ?? null : null;
  const editingBounds = editingElement ? getElementBounds(editingElement) : null;
  const invZoom = 1 / viewport.zoom;

  return (
    <div
      ref={containerRef}
      className="wb-canvas-shell"
      onDragOver={(e) => {
        if (editable && e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
        }
      }}
      onDrop={(e) => {
        if (!editable) return;
        const files = Array.from(e.dataTransfer.files).filter((f) => f.type.startsWith('image/'));
        if (files.length === 0) return;
        e.preventDefault();
        for (const file of files) {
          void insertImageFile(file, e.clientX, e.clientY);
        }
      }}
    >
      {/* Main Infinite SVG Canvas */}
      <svg
        className={cn('block h-full w-full', canvasCursorClass)}
        onPointerDown={handleCanvasPointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onPointerLeave={handlePointerLeave}
        onWheel={handleWheel}
      >
        <defs>
          <pattern
            id="wb-dot-grid"
            x={gridOffsetX}
            y={gridOffsetY}
            width={gridSpacing}
            height={gridSpacing}
            patternUnits="userSpaceOnUse"
          >
            <circle cx={dotRadius} cy={dotRadius} r={dotRadius} fill="#CBD5E1" />
          </pattern>
        </defs>

        {/* Crisp Zoom-Responsive Dot Grid */}
        <rect width="100%" height="100%" fill="#FFFFFF" />
        <rect width="100%" height="100%" fill="url(#wb-dot-grid)" />

        {/* World Space Layer */}
        <g transform={`translate(${viewport.x} ${viewport.y}) scale(${viewport.zoom})`}>
          {elements.map((el) => renderElement(el))}
          {draftElement && renderElement(draftElement, true)}

          {/* Remote Collaborator Selection Outlines */}
          {elements.map((el) => {
            const remote = remoteSelectionMap.get(el.id);
            if (!remote) return null;
            const b = getElementBounds(el);
            return (
              <g key={`rsel-${el.id}`} pointerEvents="none">
                <rect
                  x={b.x - 4 * invZoom}
                  y={b.y - 4 * invZoom}
                  width={b.width + 8 * invZoom}
                  height={b.height + 8 * invZoom}
                  rx={4 * invZoom}
                  fill="none"
                  stroke={remote.color}
                  strokeWidth={1.5 * invZoom}
                  strokeDasharray={`${5 * invZoom} ${4 * invZoom}`}
                />
                <rect
                  x={b.x - 4 * invZoom}
                  y={b.y - 22 * invZoom}
                  width={Math.max(40, remote.name.length * 7 + 12) * invZoom}
                  height={16 * invZoom}
                  rx={4 * invZoom}
                  fill={remote.color}
                />
                <text
                  x={b.x + 2 * invZoom}
                  y={b.y - 10.5 * invZoom}
                  fill="#FFFFFF"
                  fontSize={11 * invZoom}
                  fontWeight={600}
                  fontFamily="IBM Plex Sans, system-ui, sans-serif"
                >
                  {remote.name}
                </text>
              </g>
            );
          })}

          {/* Local Selection Bounding Boxes */}
          {editable &&
            selectedElements.map((el) => {
              const b = getElementBounds(el);
              return (
                <rect
                  key={`sel-${el.id}`}
                  x={b.x - 3 * invZoom}
                  y={b.y - 3 * invZoom}
                  width={b.width + 6 * invZoom}
                  height={b.height + 6 * invZoom}
                  rx={4 * invZoom}
                  fill="none"
                  stroke="#1D4ED8"
                  strokeWidth={1.5 * invZoom}
                  pointerEvents="none"
                />
              );
            })}

          {/* 8 Corner/Edge Resize Handles (Single Selected Shape) */}
          {singleResizable &&
            primarySelected &&
            (() => {
              const b = getElementBounds(primarySelected);
              const size = 8 * invZoom;
              return HANDLE_POSITIONS.map((h) => {
                const hx = b.x + b.width * h.xFrac - size / 2;
                const hy = b.y + b.height * h.yFrac - size / 2;
                return (
                  <rect
                    key={h.id}
                    x={hx}
                    y={hy}
                    width={size}
                    height={size}
                    rx={2 * invZoom}
                    fill="#FFFFFF"
                    stroke="#1D4ED8"
                    strokeWidth={1.5 * invZoom}
                    style={{ cursor: h.cursor }}
                    onPointerDown={(e) => handleResizeHandlePointerDown(e, primarySelected, h.id)}
                  />
                );
              });
            })()}

          {/* Marquee Selection Box */}
          {marqueeBounds && (
            <rect
              x={marqueeBounds.x}
              y={marqueeBounds.y}
              width={marqueeBounds.width}
              height={marqueeBounds.height}
              fill="rgba(29, 78, 216, 0.08)"
              stroke="#1D4ED8"
              strokeWidth={1.25 * invZoom}
              strokeDasharray={`${4 * invZoom} ${3 * invZoom}`}
              pointerEvents="none"
            />
          )}

          {/* Eraser Preview Ring */}
          {editable && activeTool === 'eraser' && eraserCursor && (
            <circle
              cx={eraserCursor.x}
              cy={eraserCursor.y}
              r={12 * invZoom}
              fill="rgba(185, 28, 28, 0.08)"
              stroke="#B91C1C"
              strokeWidth={1.5 * invZoom}
              strokeDasharray={`${3 * invZoom} ${3 * invZoom}`}
              pointerEvents="none"
            />
          )}

          {/* Remote Live Cursors */}
          {remotes.map((remote) => {
            if (!remote.cursor) return null;
            const { x, y } = remote.cursor;
            return (
              <g
                key={`cursor-${remote.clientId}`}
                transform={`translate(${x} ${y}) scale(${invZoom})`}
                pointerEvents="none"
              >
                <path
                  d="M 0 0 L 0 16 L 4.5 12.2 L 8.2 19 L 10.6 17.7 L 6.9 11.1 L 12.5 11.1 Z"
                  fill={remote.color}
                  stroke="#FFFFFF"
                  strokeWidth={1.5}
                  strokeLinejoin="round"
                />
                <rect
                  x={12}
                  y={14}
                  width={Math.max(48, remote.name.length * 7 + 14)}
                  height={20}
                  rx={6}
                  fill={remote.color}
                />
                <text
                  x={19}
                  y={28}
                  fill="#FFFFFF"
                  fontSize={11}
                  fontWeight={600}
                  fontFamily="IBM Plex Sans, system-ui, sans-serif"
                >
                  {remote.name}
                </text>
              </g>
            );
          })}
        </g>
      </svg>

      {/* Inline HTML Overlay Editor for Text / Sticky / Shape Labels (outside SVG so focus & typing always work) */}
      {editable &&
        editingElement &&
        editingBounds &&
        (() => {
          const pad =
            editingElement.type === 'sticky' ? 12 : editingElement.type === 'text' ? 0 : 10;
          const boxX = viewport.x + (editingBounds.x + pad) * viewport.zoom;
          const boxY = viewport.y + (editingBounds.y + pad) * viewport.zoom;
          const boxW = Math.max(80, editingBounds.width - pad * 2) * viewport.zoom;
          const boxH = Math.max(36, editingBounds.height - pad * 2) * viewport.zoom;
          const fontSizePx = (editingElement.fontSize ?? 15) * viewport.zoom;

          return (
            <div
              className="absolute z-10"
              style={{
                left: `${boxX}px`,
                top: `${boxY}px`,
                width: `${boxW}px`,
                minHeight: `${boxH}px`,
              }}
              onPointerDown={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
            >
              <textarea
                ref={inlineTextareaRef}
                autoFocus
                aria-label="Whiteboard text input"
                placeholder={
                  editingElement.type === 'sticky' ? 'Write a note…' : 'Type text…'
                }
                className={cn(
                  'wb-inline-editor block w-full',
                  editingElement.type === 'text' &&
                    'rounded-[4px] border border-brand/70 bg-surface/90 px-1.5 py-0.5 shadow-sm',
                )}
                style={{
                  minHeight: `${boxH}px`,
                  height: `${boxH}px`,
                  fontSize: `${fontSizePx}px`,
                  fontWeight: editingElement.type === 'sticky' ? 400 : 500,
                  textAlign:
                    editingElement.type === 'rect' ||
                    editingElement.type === 'ellipse' ||
                    editingElement.type === 'diamond'
                      ? 'center'
                      : 'left',
                  color: editingElement.type === 'text' ? editingElement.stroke : '#0F172A',
                }}
                value={editingElement.text ?? ''}
                onChange={(e) => {
                  const nextText = e.target.value;
                  let nextHeight = editingElement.height;
                  if (editingElement.type === 'text') {
                    const neededWorldH = Math.ceil(e.target.scrollHeight / viewport.zoom);
                    if (neededWorldH > editingElement.height) {
                      nextHeight = neededWorldH;
                    }
                  }
                  commitElement({
                    ...editingElement,
                    text: nextText,
                    height: nextHeight,
                    updatedAt: Date.now(),
                  });
                }}
                onPointerDown={(e) => e.stopPropagation()}
                onMouseDown={(e) => e.stopPropagation()}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    setEditingId(null);
                  }
                }}
                onBlur={() => {
                  if (performance.now() - editingOpenedAtRef.current < 150) {
                    inlineTextareaRef.current?.focus();
                    return;
                  }
                  setEditingId(null);
                }}
              />
            </div>
          );
        })()}

      {/* Top Floating Studio Tool Dock (Editable) or Read-Only Pill */}
      {editable ? (
        <div
          role="toolbar"
          aria-label="Whiteboard tools"
          className="absolute left-1/2 top-4 z-20 flex max-w-[calc(100%-24px)] -translate-x-1/2 items-center gap-0.5 overflow-x-auto rounded-[10px] border border-border bg-surface p-1 shadow-md"
        >
          {TOOL_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = tool === item.id && !spacePressed;
            return (
              <button
                key={item.id}
                type="button"
                title={`${item.label} (${item.shortcut})`}
                aria-label={item.label}
                aria-pressed={isActive}
                onClick={() => setTool(item.id)}
                className={cn(
                  'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[6px] transition-colors',
                  'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand',
                  isActive
                    ? 'bg-brand-soft text-brand'
                    : 'text-ink-secondary hover:bg-muted hover:text-ink',
                )}
              >
                <Icon className="h-4 w-4" strokeWidth={1.75} />
              </button>
            );
          })}

          <span aria-hidden="true" className="mx-1 h-5 w-px shrink-0 bg-border" />

          <button
            type="button"
            title="Undo (Ctrl+Z)"
            aria-label="Undo"
            disabled={!canUndo}
            onClick={() => undoManagerRef.current?.undo()}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[6px] text-ink-secondary transition-colors hover:bg-muted hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Undo2 className="h-4 w-4" strokeWidth={1.75} />
          </button>
          <button
            type="button"
            title="Redo (Ctrl+Shift+Z)"
            aria-label="Redo"
            disabled={!canRedo}
            onClick={() => undoManagerRef.current?.redo()}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[6px] text-ink-secondary transition-colors hover:bg-muted hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Redo2 className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>
      ) : (
        <div className="absolute left-4 top-4 z-20 flex items-center gap-2 rounded-[8px] border border-border bg-surface px-3 py-1.5 text-[12px] font-medium text-ink-secondary shadow-sm">
          <Eye className="h-3.5 w-3.5 text-ink-tertiary" strokeWidth={1.75} />
          <span>{role === 'commenter' ? 'Comment-only canvas' : 'View-only canvas'}</span>
        </div>
      )}

      {/* Right Floating Properties Panel when Elements Selected */}
      {editable && selectedElements.length > 0 && (
        <aside
          aria-label="Element properties"
          className="absolute right-4 top-16 z-20 w-56 rounded-[10px] border border-border bg-surface p-3.5 shadow-md"
        >
          <div className="flex items-center justify-between pb-2.5">
            <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-ink-secondary">
              {selectedElements.length === 1 ? primarySelected?.type : `${selectedElements.length} selected`}
            </span>
            <button
              type="button"
              onClick={deleteSelected}
              title="Delete (Backspace)"
              aria-label="Delete selected"
              className="inline-flex h-6 w-6 items-center justify-center rounded-[4px] text-ink-tertiary hover:bg-danger-soft hover:text-danger"
            >
              <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
            </button>
          </div>

          {/* Fill Swatches */}
          <div className="border-t border-border py-2.5">
            <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.04em] text-ink-tertiary">
              Fill
            </span>
            <div className="grid grid-cols-6 gap-1.5">
              {FILL_SWATCHES.map((swatch) => {
                const isSelected = primarySelected?.fill === swatch;
                return (
                  <button
                    key={swatch}
                    type="button"
                    aria-label={swatch === 'transparent' ? 'No fill' : `Fill ${swatch}`}
                    onClick={() => updateSelectedElements((el) => ({ ...el, fill: swatch }))}
                    className={cn(
                      'h-6 w-6 rounded-[4px] border transition-transform hover:scale-105',
                      isSelected ? 'border-brand ring-1 ring-brand' : 'border-border-strong',
                    )}
                    style={{
                      backgroundColor: swatch === 'transparent' ? '#FFFFFF' : swatch,
                      backgroundImage:
                        swatch === 'transparent'
                          ? 'linear-gradient(135deg, transparent 45%, #B91C1C 45%, #B91C1C 55%, transparent 55%)'
                          : undefined,
                    }}
                  />
                );
              })}
            </div>
          </div>

          {/* Stroke Swatches */}
          <div className="border-t border-border py-2.5">
            <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.04em] text-ink-tertiary">
              Stroke
            </span>
            <div className="flex flex-wrap gap-1.5">
              {WB_STROKE_COLORS.map((swatch) => {
                const isSelected = primarySelected?.stroke === swatch;
                return (
                  <button
                    key={swatch}
                    type="button"
                    aria-label={`Stroke ${swatch}`}
                    onClick={() => updateSelectedElements((el) => ({ ...el, stroke: swatch }))}
                    className={cn(
                      'h-6 w-6 rounded-[4px] border transition-transform hover:scale-105',
                      isSelected ? 'border-brand ring-1 ring-brand' : 'border-border',
                    )}
                    style={{ backgroundColor: swatch }}
                  />
                );
              })}
            </div>
          </div>

          {/* Stroke Width */}
          <div className="border-t border-border py-2.5">
            <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.04em] text-ink-tertiary">
              Width
            </span>
            <div className="grid grid-cols-4 gap-1">
              {STROKE_WIDTHS.map((w) => {
                const isSelected = primarySelected?.strokeWidth === w;
                return (
                  <button
                    key={w}
                    type="button"
                    onClick={() => updateSelectedElements((el) => ({ ...el, strokeWidth: w }))}
                    className={cn(
                      'h-7 rounded-[6px] font-mono text-[12px] font-medium tabular-nums transition-colors',
                      isSelected
                        ? 'bg-brand-soft text-brand'
                        : 'bg-muted text-ink-secondary hover:text-ink',
                    )}
                  >
                    {w}px
                  </button>
                );
              })}
            </div>
          </div>

          {/* Opacity */}
          <div className="border-t border-border py-2.5">
            <div className="mb-1.5 flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-ink-tertiary">
                Opacity
              </span>
              <span className="font-mono text-[11px] tabular-nums text-ink-secondary">
                {Math.round((primarySelected?.opacity ?? 1) * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0.2}
              max={1}
              step={0.05}
              value={primarySelected?.opacity ?? 1}
              onChange={(e) => {
                const opacity = Number(e.target.value);
                updateSelectedElements((el) => ({ ...el, opacity }));
              }}
              className="wb-range-input"
            />
          </div>

          {/* Font Size */}
          {supportsTextProps && (
            <div className="border-t border-border py-2.5">
              <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.04em] text-ink-tertiary">
                Text Size
              </span>
              <div className="grid grid-cols-3 gap-1">
                {FONT_SIZES.map((sz) => {
                  const isSelected = (primarySelected?.fontSize ?? 15) === sz;
                  return (
                    <button
                      key={sz}
                      type="button"
                      onClick={() => updateSelectedElements((el) => ({ ...el, fontSize: sz }))}
                      className={cn(
                        'h-7 rounded-[6px] font-mono text-[12px] font-medium tabular-nums transition-colors',
                        isSelected
                          ? 'bg-brand-soft text-brand'
                          : 'bg-muted text-ink-secondary hover:text-ink',
                      )}
                    >
                      {sz}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Layer & Duplicate Actions */}
          <div className="grid grid-cols-3 gap-1 border-t border-border pt-2.5">
            <button
              type="button"
              onClick={bringToFront}
              title="Bring to Front"
              aria-label="Bring to Front"
              className="inline-flex h-8 items-center justify-center rounded-[6px] bg-muted text-ink-secondary hover:text-ink"
            >
              <BringToFront className="h-3.5 w-3.5" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              onClick={sendToBack}
              title="Send to Back"
              aria-label="Send to Back"
              className="inline-flex h-8 items-center justify-center rounded-[6px] bg-muted text-ink-secondary hover:text-ink"
            >
              <SendToBack className="h-3.5 w-3.5" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              onClick={duplicateSelected}
              title="Duplicate (Ctrl+D)"
              aria-label="Duplicate"
              className="inline-flex h-8 items-center justify-center rounded-[6px] bg-muted text-ink-secondary hover:text-ink"
            >
              <Copy className="h-3.5 w-3.5" strokeWidth={1.75} />
            </button>
          </div>
        </aside>
      )}

      {/* Bottom-Left Zoom Controls */}
      <div className="absolute bottom-4 left-4 z-20 flex items-center gap-0.5 rounded-[8px] border border-border bg-surface p-1 shadow-sm">
        <button
          type="button"
          onClick={() => zoomAt(0.85)}
          title="Zoom Out"
          aria-label="Zoom Out"
          className="inline-flex h-7 w-7 items-center justify-center rounded-[6px] text-ink-secondary hover:bg-muted hover:text-ink"
        >
          <Minus className="h-3.5 w-3.5" strokeWidth={1.75} />
        </button>
        <button
          type="button"
          onClick={() => setViewport((prev) => ({ ...prev, zoom: 1 }))}
          title="Reset Zoom to 100%"
          className="min-w-[50px] rounded-[6px] px-1.5 py-1 font-mono text-[12px] font-medium tabular-nums text-ink hover:bg-muted"
        >
          {Math.round(viewport.zoom * 100)}%
        </button>
        <button
          type="button"
          onClick={() => zoomAt(1.18)}
          title="Zoom In"
          aria-label="Zoom In"
          className="inline-flex h-7 w-7 items-center justify-center rounded-[6px] text-ink-secondary hover:bg-muted hover:text-ink"
        >
          <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
        </button>
        <span aria-hidden="true" className="mx-0.5 h-4 w-px bg-border" />
        <button
          type="button"
          onClick={fitToContent}
          title="Fit to Content"
          aria-label="Fit to Content"
          className="inline-flex h-7 w-7 items-center justify-center rounded-[6px] text-ink-secondary hover:bg-muted hover:text-ink"
        >
          <Maximize2 className="h-3.5 w-3.5" strokeWidth={1.75} />
        </button>
      </div>
    </div>
  );
}

export default WhiteboardEditor;
