import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { EditorContent, useEditor, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Collaboration from '@tiptap/extension-collaboration';
import CollaborationCursor from '@tiptap/extension-collaboration-cursor';
import Highlight from '@tiptap/extension-highlight';
import Placeholder from '@tiptap/extension-placeholder';
import TaskItem from '@tiptap/extension-task-item';
import TaskList from '@tiptap/extension-task-list';
import TextAlign from '@tiptap/extension-text-align';
import Underline from '@tiptap/extension-underline';
import type * as Y from 'yjs';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  ChevronDown,
  Code,
  CodeSquare,
  Columns2,
  Eye,
  Highlighter,
  Image as ImageIcon,
  Italic,
  Link as LinkIcon,
  List,
  ListChecks,
  ListOrdered,
  ListTree,
  Minus,
  Quote,
  Redo2,
  Rows3,
  Strikethrough,
  Table as TableIcon,
  Trash2,
  Underline as UnderlineIcon,
  Undo2,
  Unlink,
  X,
} from 'lucide-react';
import { canEdit } from '@collabstudio/shared';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';
import type { BaseEditorProps } from '../types';
import {
  ImageExtension,
  LinkExtension,
  TableCellExtension,
  TableExtension,
  TableHeaderExtension,
  TableRowExtension,
  isInTable,
} from './extensions';
import {
  buildStandaloneHtml,
  tipTapJsonToMarkdown,
} from './export';
import { downloadDocx } from './exportDocx';
import './doc-editor.css';

export type DocEditorProps = BaseEditorProps;

interface OutlineItem {
  id: string;
  level: 1 | 2 | 3;
  text: string;
  pos: number;
}

interface DocStats {
  words: number;
  characters: number;
  readingMinutes: number;
}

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

function extractOutline(editor: Editor): OutlineItem[] {
  const items: OutlineItem[] = [];
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === 'heading') {
      const level = Number(node.attrs.level);
      if (level === 1 || level === 2 || level === 3) {
        const text = node.textContent.trim();
        if (text) {
          items.push({
            id: `heading-${pos}`,
            level,
            text,
            pos,
          });
        }
      }
    }
  });
  return items;
}

function computeStats(editor: Editor): DocStats {
  const text = editor.getText({ blockSeparator: ' ' });
  const trimmed = text.trim();
  const words = trimmed ? trimmed.split(/\s+/).filter(Boolean).length : 0;
  const characters = text.replace(/\n/g, '').length;
  const readingMinutes = words === 0 ? 0 : Math.max(1, Math.ceil(words / 220));
  return { words, characters, readingMinutes };
}

function getCursorUser(provider: BaseEditorProps['provider']): Record<string, unknown> {
  const local = provider.awareness.getLocalState() as Record<string, unknown> | null;
  const userObj =
    local?.user && typeof local.user === 'object'
      ? (local.user as Record<string, unknown>)
      : null;

  return {
    id: typeof userObj?.id === 'string' ? userObj.id : 'guest',
    name: typeof userObj?.name === 'string' ? userObj.name : 'Collaborator',
    color: typeof userObj?.color === 'string' ? userObj.color : '#1D4ED8',
    role: typeof userObj?.role === 'string' ? userObj.role : undefined,
  };
}

interface ToolbarButtonProps {
  onClick: () => void;
  title: string;
  active?: boolean;
  disabled?: boolean;
  danger?: boolean;
  children: ReactNode;
}

function ToolbarButton({
  onClick,
  title,
  active,
  disabled,
  danger,
  children,
}: ToolbarButtonProps) {
  return (
    <button
      type="button"
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      disabled={disabled}
      title={title}
      aria-label={title}
      aria-pressed={active}
      className={cn(
        'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] transition-colors',
        'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand',
        'disabled:cursor-not-allowed disabled:opacity-40',
        active
          ? 'bg-brand-soft text-brand'
          : danger
            ? 'text-ink-secondary hover:bg-danger-soft hover:text-danger'
            : 'text-ink-secondary hover:bg-muted hover:text-ink',
      )}
    >
      {children}
    </button>
  );
}

function ToolbarDivider() {
  return <span aria-hidden="true" className="mx-1 h-4 w-px shrink-0 bg-border" />;
}

export function DocEditor(props: DocEditorProps) {
  const docKey = getDocIdentityKey(props.ydoc);
  return <DocEditorInner key={docKey} {...props} />;
}

function DocEditorInner({ ydoc, provider, role, documentTitle, onExportRef }: DocEditorProps) {
  const editable = canEdit(role);
  const [outlineOpen, setOutlineOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true,
  );
  const [outline, setOutline] = useState<OutlineItem[]>([]);
  const [stats, setStats] = useState<DocStats>({ words: 0, characters: 0, readingMinutes: 0 });
  const [inTable, setInTable] = useState(false);

  // Toolbar popovers
  const [headingMenuOpen, setHeadingMenuOpen] = useState(false);
  const [linkPopoverOpen, setLinkPopoverOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState('');
  const [imagePopoverOpen, setImagePopoverOpen] = useState(false);
  const [imageUrl, setImageUrl] = useState('');
  const [imageAlt, setImageAlt] = useState('');
  const [uploadingImage, setUploadingImage] = useState(false);

  const headingMenuRef = useRef<HTMLDivElement>(null);
  const linkPopoverRef = useRef<HTMLDivElement>(null);
  const imagePopoverRef = useRef<HTMLDivElement>(null);
  const imageFileInputRef = useRef<HTMLInputElement>(null);
  const documentTitleRef = useRef(documentTitle);
  documentTitleRef.current = documentTitle;

  const uploadAndInsertImage = useCallback(async (targetEditor: Editor | null, file: File) => {
    if (!targetEditor || !file.type.startsWith('image/')) return;
    setUploadingImage(true);
    try {
      const uploaded = await api.uploadMedia(file);
      targetEditor
        .chain()
        .focus()
        .setImage({ src: uploaded.url, alt: file.name.replace(/\.[^.]+$/, '') })
        .run();
    } catch {
      // Fallback: ignore if upload rejected
    } finally {
      setUploadingImage(false);
    }
  }, []);

  const cursorUser = useMemo(() => getCursorUser(provider), [provider]);

  const editor = useEditor(
    {
      editable,
      extensions: [
        StarterKit.configure({
          history: false,
        }),
        Underline,
        Highlight.configure({
          multicolor: false,
        }),
        TextAlign.configure({
          types: ['heading', 'paragraph'],
        }),
        TaskList,
        TaskItem.configure({
          nested: true,
        }),
        Placeholder.configure({
          placeholder: editable
            ? 'Start writing your document…'
            : 'This document is currently empty.',
        }),
        LinkExtension,
        ImageExtension,
        TableExtension,
        TableRowExtension,
        TableHeaderExtension,
        TableCellExtension,
        Collaboration.configure({
          document: ydoc,
        }),
        CollaborationCursor.configure({
          provider,
          user: cursorUser,
          render: (user) => {
            const caret = document.createElement('span');
            caret.classList.add('collaboration-cursor__caret');
            caret.style.borderColor = String(user.color || '#1D4ED8');

            const label = document.createElement('div');
            label.classList.add('collaboration-cursor__label');
            label.style.backgroundColor = String(user.color || '#1D4ED8');
            label.textContent = String(user.name || 'Collaborator');

            caret.appendChild(label);
            return caret;
          },
        }),
      ],
      editorProps: {
        attributes: {
          class: 'doc-prose-surface',
          spellcheck: 'true',
        },
        handleDrop: (view, event, _slice, moved) => {
          if (moved || !editable) return false;
          const files = Array.from(event.dataTransfer?.files ?? []).filter((f) =>
            f.type.startsWith('image/'),
          );
          if (files.length === 0) return false;
          event.preventDefault();
          for (const file of files) {
            void api
              .uploadMedia(file)
              .then((uploaded) => {
                const { schema } = view.state;
                const node = schema.nodes.image?.create({
                  src: uploaded.url,
                  alt: file.name.replace(/\.[^.]+$/, ''),
                });
                if (node) {
                  const coords = view.posAtCoords({ left: event.clientX, top: event.clientY });
                  const tr = view.state.tr.insert(
                    coords ? coords.pos : view.state.selection.from,
                    node,
                  );
                  view.dispatch(tr);
                }
              })
              .catch(() => {});
          }
          return true;
        },
        handlePaste: (view, event) => {
          if (!editable) return false;
          const items = Array.from(event.clipboardData?.items ?? []);
          const imageItem = items.find((item) => item.type.startsWith('image/'));
          if (!imageItem) return false;
          const file = imageItem.getAsFile();
          if (!file) return false;
          event.preventDefault();
          void api
            .uploadMedia(file)
            .then((uploaded) => {
              const { schema } = view.state;
              const node = schema.nodes.image?.create({
                src: uploaded.url,
                alt: file.name || 'Pasted image',
              });
              if (node) {
                view.dispatch(view.state.tr.replaceSelectionWith(node));
              }
            })
            .catch(() => {});
          return true;
        },
      },
      onCreate: ({ editor: instance }) => {
        setOutline(extractOutline(instance));
        setStats(computeStats(instance));
        setInTable(isInTable(instance.state));
      },
      onUpdate: ({ editor: instance }) => {
        setOutline(extractOutline(instance));
        setStats(computeStats(instance));
        setInTable(isInTable(instance.state));
      },
      onSelectionUpdate: ({ editor: instance }) => {
        setInTable(isInTable(instance.state));
      },
    },
    [ydoc, provider],
  );

  // Sync editability if user role changes dynamically (e.g. role_changed room event)
  useEffect(() => {
    if (editor && editor.isEditable !== editable) {
      editor.setEditable(editable);
    }
  }, [editor, editable]);

  // Close popovers on outside click
  useEffect(() => {
    const handleOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (headingMenuOpen && headingMenuRef.current && !headingMenuRef.current.contains(target)) {
        setHeadingMenuOpen(false);
      }
      if (linkPopoverOpen && linkPopoverRef.current && !linkPopoverRef.current.contains(target)) {
        setLinkPopoverOpen(false);
      }
      if (imagePopoverOpen && imagePopoverRef.current && !imagePopoverRef.current.contains(target)) {
        setImagePopoverOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [headingMenuOpen, linkPopoverOpen, imagePopoverOpen]);

  // Register export handle for workspace toolbar
  useEffect(() => {
    if (!onExportRef) return;
    onExportRef.current = {
      exportHtml: () => {
        if (!editor) return '';
        return buildStandaloneHtml(documentTitleRef.current, editor.getHTML());
      },
      exportMarkdown: () => {
        if (!editor) return '';
        return tipTapJsonToMarkdown(editor.getJSON());
      },
      exportDocx: async () => {
        if (!editor) return;
        await downloadDocx(documentTitleRef.current, editor.getJSON());
      },
      getSelectedText: () => {
        if (!editor) return '';
        const { from, to } = editor.state.selection;
        if (from === to) return '';
        return editor.state.doc.textBetween(from, to, ' ').trim().slice(0, 140);
      },
    };
    return () => {
      if (onExportRef) onExportRef.current = null;
    };
  }, [editor, onExportRef]);

  const scrollToHeading = useCallback(
    (item: OutlineItem) => {
      if (!editor) return;
      try {
        const dom = editor.view.nodeDOM(item.pos);
        if (dom instanceof HTMLElement) {
          dom.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
        editor.chain().focus().setTextSelection(Math.min(item.pos + 1, editor.state.doc.content.size)).run();
      } catch {
        // Ignore stale position if doc changed concurrently
      }
      if (window.innerWidth < 1024) {
        setOutlineOpen(false);
      }
    },
    [editor],
  );

  const openLinkPopover = useCallback(() => {
    if (!editor) return;
    const attrs = editor.getAttributes('link');
    setLinkUrl(typeof attrs.href === 'string' ? attrs.href : '');
    setImagePopoverOpen(false);
    setHeadingMenuOpen(false);
    setLinkPopoverOpen((open) => !open);
  }, [editor]);

  const applyLink = useCallback(() => {
    if (!editor) return;
    const trimmed = linkUrl.trim();
    if (!trimmed) {
      editor.chain().focus().unsetLink().run();
    } else {
      editor.chain().focus().setLink({ href: trimmed }).run();
    }
    setLinkPopoverOpen(false);
  }, [editor, linkUrl]);

  const applyImage = useCallback(() => {
    if (!editor) return;
    const trimmed = imageUrl.trim();
    if (trimmed) {
      editor.chain().focus().setImage({ src: trimmed, alt: imageAlt.trim() }).run();
    }
    setImageUrl('');
    setImageAlt('');
    setImagePopoverOpen(false);
  }, [editor, imageUrl, imageAlt]);

  const currentHeadingLabel = editor?.isActive('heading', { level: 1 })
    ? 'Heading 1'
    : editor?.isActive('heading', { level: 2 })
      ? 'Heading 2'
      : editor?.isActive('heading', { level: 3 })
        ? 'Heading 3'
        : 'Paragraph';

  return (
    <div className="flex h-full min-h-0 w-full flex-col bg-canvas">
      {/* Formatting Toolbar or Read-Only Strip */}
      {editable ? (
        <div
          role="toolbar"
          aria-label="Document formatting"
          className="flex shrink-0 flex-wrap items-center gap-0.5 border-b border-border bg-surface px-3 py-1.5"
        >
          {/* Undo / Redo */}
          <ToolbarButton
            title="Undo (Ctrl+Z)"
            onClick={() => editor?.chain().focus().undo().run()}
            disabled={!editor?.can().undo()}
          >
            <Undo2 className="h-4 w-4" strokeWidth={1.75} />
          </ToolbarButton>
          <ToolbarButton
            title="Redo (Ctrl+Shift+Z)"
            onClick={() => editor?.chain().focus().redo().run()}
            disabled={!editor?.can().redo()}
          >
            <Redo2 className="h-4 w-4" strokeWidth={1.75} />
          </ToolbarButton>

          <ToolbarDivider />

          {/* Heading Dropdown */}
          <div ref={headingMenuRef} className="relative">
            <button
              type="button"
              onClick={() => {
                setLinkPopoverOpen(false);
                setImagePopoverOpen(false);
                setHeadingMenuOpen((open) => !open);
              }}
              aria-haspopup="menu"
              aria-expanded={headingMenuOpen}
              className="inline-flex h-7 min-w-[104px] items-center justify-between gap-1.5 rounded-[6px] px-2 text-[13px] font-medium text-ink transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand"
            >
              <span className="truncate">{currentHeadingLabel}</span>
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-ink-tertiary" strokeWidth={1.75} />
            </button>

            {headingMenuOpen && (
              <div
                role="menu"
                className="absolute left-0 top-full z-30 mt-1 w-44 rounded-[8px] border border-border bg-surface p-1 shadow-md"
              >
                {[
                  {
                    label: 'Paragraph',
                    className: 'text-[13px] font-normal',
                    active: !editor?.isActive('heading'),
                    run: () => editor?.chain().focus().setParagraph().run(),
                  },
                  {
                    label: 'Heading 1',
                    className: 'font-display text-[17px] font-bold',
                    active: editor?.isActive('heading', { level: 1 }),
                    run: () => editor?.chain().focus().toggleHeading({ level: 1 }).run(),
                  },
                  {
                    label: 'Heading 2',
                    className: 'font-display text-[15px] font-semibold',
                    active: editor?.isActive('heading', { level: 2 }),
                    run: () => editor?.chain().focus().toggleHeading({ level: 2 }).run(),
                  },
                  {
                    label: 'Heading 3',
                    className: 'font-display text-[13px] font-semibold',
                    active: editor?.isActive('heading', { level: 3 }),
                    run: () => editor?.chain().focus().toggleHeading({ level: 3 }).run(),
                  },
                ].map((opt) => (
                  <button
                    key={opt.label}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      opt.run();
                      setHeadingMenuOpen(false);
                    }}
                    className={cn(
                      'flex w-full items-center rounded-[6px] px-2.5 py-1.5 text-left transition-colors',
                      opt.className,
                      opt.active
                        ? 'bg-brand-soft text-brand'
                        : 'text-ink hover:bg-muted',
                    )}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <ToolbarDivider />

          {/* Inline Marks */}
          <ToolbarButton
            title="Bold (Ctrl+B)"
            active={editor?.isActive('bold')}
            onClick={() => editor?.chain().focus().toggleBold().run()}
          >
            <Bold className="h-4 w-4" strokeWidth={1.75} />
          </ToolbarButton>
          <ToolbarButton
            title="Italic (Ctrl+I)"
            active={editor?.isActive('italic')}
            onClick={() => editor?.chain().focus().toggleItalic().run()}
          >
            <Italic className="h-4 w-4" strokeWidth={1.75} />
          </ToolbarButton>
          <ToolbarButton
            title="Underline (Ctrl+U)"
            active={editor?.isActive('underline')}
            onClick={() => editor?.chain().focus().toggleUnderline().run()}
          >
            <UnderlineIcon className="h-4 w-4" strokeWidth={1.75} />
          </ToolbarButton>
          <ToolbarButton
            title="Strikethrough"
            active={editor?.isActive('strike')}
            onClick={() => editor?.chain().focus().toggleStrike().run()}
          >
            <Strikethrough className="h-4 w-4" strokeWidth={1.75} />
          </ToolbarButton>
          <ToolbarButton
            title="Inline Code"
            active={editor?.isActive('code')}
            onClick={() => editor?.chain().focus().toggleCode().run()}
          >
            <Code className="h-4 w-4" strokeWidth={1.75} />
          </ToolbarButton>
          <ToolbarButton
            title="Highlight"
            active={editor?.isActive('highlight')}
            onClick={() => editor?.chain().focus().toggleHighlight().run()}
          >
            <Highlighter className="h-4 w-4" strokeWidth={1.75} />
          </ToolbarButton>

          <ToolbarDivider />

          {/* Alignment */}
          <ToolbarButton
            title="Align Left"
            active={editor?.isActive({ textAlign: 'left' })}
            onClick={() => editor?.chain().focus().setTextAlign('left').run()}
          >
            <AlignLeft className="h-4 w-4" strokeWidth={1.75} />
          </ToolbarButton>
          <ToolbarButton
            title="Align Center"
            active={editor?.isActive({ textAlign: 'center' })}
            onClick={() => editor?.chain().focus().setTextAlign('center').run()}
          >
            <AlignCenter className="h-4 w-4" strokeWidth={1.75} />
          </ToolbarButton>
          <ToolbarButton
            title="Align Right"
            active={editor?.isActive({ textAlign: 'right' })}
            onClick={() => editor?.chain().focus().setTextAlign('right').run()}
          >
            <AlignRight className="h-4 w-4" strokeWidth={1.75} />
          </ToolbarButton>

          <ToolbarDivider />

          {/* Lists & Blocks */}
          <ToolbarButton
            title="Bullet List"
            active={editor?.isActive('bulletList')}
            onClick={() => editor?.chain().focus().toggleBulletList().run()}
          >
            <List className="h-4 w-4" strokeWidth={1.75} />
          </ToolbarButton>
          <ToolbarButton
            title="Numbered List"
            active={editor?.isActive('orderedList')}
            onClick={() => editor?.chain().focus().toggleOrderedList().run()}
          >
            <ListOrdered className="h-4 w-4" strokeWidth={1.75} />
          </ToolbarButton>
          <ToolbarButton
            title="Task List"
            active={editor?.isActive('taskList')}
            onClick={() => editor?.chain().focus().toggleTaskList().run()}
          >
            <ListChecks className="h-4 w-4" strokeWidth={1.75} />
          </ToolbarButton>
          <ToolbarButton
            title="Blockquote"
            active={editor?.isActive('blockquote')}
            onClick={() => editor?.chain().focus().toggleBlockquote().run()}
          >
            <Quote className="h-4 w-4" strokeWidth={1.75} />
          </ToolbarButton>
          <ToolbarButton
            title="Code Block"
            active={editor?.isActive('codeBlock')}
            onClick={() => editor?.chain().focus().toggleCodeBlock().run()}
          >
            <CodeSquare className="h-4 w-4" strokeWidth={1.75} />
          </ToolbarButton>
          <ToolbarButton
            title="Horizontal Rule"
            onClick={() => editor?.chain().focus().setHorizontalRule().run()}
          >
            <Minus className="h-4 w-4" strokeWidth={1.75} />
          </ToolbarButton>

          <ToolbarDivider />

          {/* Insert Table & Contextual Controls */}
          <ToolbarButton
            title="Insert 3×3 Table"
            active={inTable}
            onClick={() =>
              editor?.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()
            }
          >
            <TableIcon className="h-4 w-4" strokeWidth={1.75} />
          </ToolbarButton>
          {inTable && (
            <>
              <ToolbarButton
                title="Add Row Below"
                onClick={() => editor?.chain().focus().addRowAfter().run()}
              >
                <Rows3 className="h-4 w-4" strokeWidth={1.75} />
              </ToolbarButton>
              <ToolbarButton
                title="Add Column After"
                onClick={() => editor?.chain().focus().addColumnAfter().run()}
              >
                <Columns2 className="h-4 w-4" strokeWidth={1.75} />
              </ToolbarButton>
              <ToolbarButton
                title="Delete Table"
                danger
                onClick={() => editor?.chain().focus().deleteTable().run()}
              >
                <Trash2 className="h-4 w-4" strokeWidth={1.75} />
              </ToolbarButton>
            </>
          )}

          {/* Insert Link Popover */}
          <div ref={linkPopoverRef} className="relative">
            <ToolbarButton
              title="Insert Link"
              active={linkPopoverOpen || editor?.isActive('link')}
              onClick={openLinkPopover}
            >
              <LinkIcon className="h-4 w-4" strokeWidth={1.75} />
            </ToolbarButton>
            {linkPopoverOpen && (
              <div className="absolute right-0 top-full z-30 mt-1.5 w-72 rounded-[8px] border border-border bg-surface p-3 shadow-md">
                <label className="mb-1.5 block text-[12px] font-medium text-ink-secondary">
                  Link URL
                </label>
                <input
                  type="url"
                  value={linkUrl}
                  onChange={(e) => setLinkUrl(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      applyLink();
                    } else if (e.key === 'Escape') {
                      setLinkPopoverOpen(false);
                    }
                  }}
                  placeholder="https://example.com"
                  autoFocus
                  className="h-8 w-full rounded-[6px] border border-border bg-surface px-2.5 text-[13px] text-ink placeholder:text-ink-tertiary focus:border-brand focus:outline-none"
                />
                <div className="mt-2.5 flex items-center justify-between gap-2">
                  {editor?.isActive('link') ? (
                    <button
                      type="button"
                      onClick={() => {
                        editor.chain().focus().unsetLink().run();
                        setLinkPopoverOpen(false);
                      }}
                      className="inline-flex items-center gap-1 rounded-[6px] px-2 py-1 text-[12px] font-medium text-danger hover:bg-danger-soft"
                    >
                      <Unlink className="h-3.5 w-3.5" strokeWidth={1.75} />
                      Remove
                    </button>
                  ) : (
                    <span />
                  )}
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setLinkPopoverOpen(false)}
                      className="rounded-[6px] px-2.5 py-1 text-[12px] font-medium text-ink-secondary hover:bg-muted"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={applyLink}
                      className="rounded-[6px] bg-brand px-2.5 py-1 text-[12px] font-medium text-white hover:bg-brand-hover"
                    >
                      Apply
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Insert Image Popover */}
          <div ref={imagePopoverRef} className="relative">
            <ToolbarButton
              title="Insert Image from URL"
              active={imagePopoverOpen}
              onClick={() => {
                setLinkPopoverOpen(false);
                setHeadingMenuOpen(false);
                setImagePopoverOpen((open) => !open);
              }}
            >
              <ImageIcon className="h-4 w-4" strokeWidth={1.75} />
            </ToolbarButton>
            {imagePopoverOpen && (
              <div className="absolute right-0 top-full z-30 mt-1.5 w-72 rounded-[8px] border border-border bg-surface p-3 shadow-md">
                <label className="mb-1.5 block text-[12px] font-medium text-ink-secondary">
                  Image URL
                </label>
                <input
                  type="url"
                  value={imageUrl}
                  onChange={(e) => setImageUrl(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      applyImage();
                    } else if (e.key === 'Escape') {
                      setImagePopoverOpen(false);
                    }
                  }}
                  placeholder="https://example.com/image.png"
                  autoFocus
                  className="h-8 w-full rounded-[6px] border border-border bg-surface px-2.5 text-[13px] text-ink placeholder:text-ink-tertiary focus:border-brand focus:outline-none"
                />
                <label className="mb-1.5 mt-2.5 block text-[12px] font-medium text-ink-secondary">
                  Alt text (optional)
                </label>
                <input
                  type="text"
                  value={imageAlt}
                  onChange={(e) => setImageAlt(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      applyImage();
                    } else if (e.key === 'Escape') {
                      setImagePopoverOpen(false);
                    }
                  }}
                  placeholder="Describe the image"
                  className="h-8 w-full rounded-[6px] border border-border bg-surface px-2.5 text-[13px] text-ink placeholder:text-ink-tertiary focus:border-brand focus:outline-none"
                />
                <div className="mt-2.5 flex items-center justify-between gap-2">
                  <div>
                    <input
                      ref={imageFileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) {
                          void uploadAndInsertImage(editor, file);
                          setImagePopoverOpen(false);
                        }
                        e.target.value = '';
                      }}
                    />
                    <button
                      type="button"
                      disabled={uploadingImage}
                      onClick={() => imageFileInputRef.current?.click()}
                      className="rounded-[6px] border border-border px-2 py-1 text-[12px] font-medium text-ink-secondary hover:bg-muted hover:text-ink"
                    >
                      {uploadingImage ? 'Uploading…' : 'Upload file'}
                    </button>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setImagePopoverOpen(false)}
                      className="rounded-[6px] px-2.5 py-1 text-[12px] font-medium text-ink-secondary hover:bg-muted"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={applyImage}
                      className="rounded-[6px] bg-brand px-2.5 py-1 text-[12px] font-medium text-white hover:bg-brand-hover"
                    >
                      Insert
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="flex shrink-0 items-center justify-between border-b border-border bg-muted/60 px-4 py-2 text-[13px] text-ink-secondary">
          <div className="flex items-center gap-2">
            <Eye className="h-4 w-4 text-ink-tertiary" strokeWidth={1.75} />
            <span>
              {role === 'commenter'
                ? 'Comment-only access — you can read live edits and post in room chat.'
                : 'View-only access — edits are disabled for this document.'}
            </span>
          </div>
        </div>
      )}

      {/* Main Editor Body: Collapsible Outline + Centered Document Page */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {/* Document Outline Panel */}
        {outlineOpen && (
          <aside
            aria-label="Document outline"
            className="absolute inset-y-0 left-0 z-20 flex w-60 shrink-0 flex-col border-r border-border bg-surface lg:static"
          >
            <div className="flex items-center justify-between border-b border-border px-3.5 py-2.5">
              <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-ink-secondary">
                Outline
              </span>
              <button
                type="button"
                onClick={() => setOutlineOpen(false)}
                aria-label="Close outline"
                className="inline-flex h-6 w-6 items-center justify-center rounded-[4px] text-ink-tertiary hover:bg-muted hover:text-ink"
              >
                <X className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-2">
              {outline.length === 0 ? (
                <p className="px-2 py-3 text-[12px] text-ink-tertiary">
                  Add H1, H2, or H3 headings to build a live document outline.
                </p>
              ) : (
                <nav className="flex flex-col gap-0.5">
                  {outline.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => scrollToHeading(item)}
                      className={cn(
                        'truncate rounded-[6px] px-2 py-1.5 text-left text-[13px] transition-colors hover:bg-muted hover:text-ink',
                        item.level === 1 && 'font-semibold text-ink',
                        item.level === 2 && 'pl-4 font-medium text-ink-secondary',
                        item.level === 3 && 'pl-7 font-normal text-ink-tertiary',
                      )}
                      title={item.text}
                    >
                      {item.text}
                    </button>
                  ))}
                </nav>
              )}
            </div>
          </aside>
        )}

        {/* Scrollable Document Page Canvas */}
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-8 sm:px-8 sm:py-10">
          <div className="mx-auto w-full max-w-3xl rounded-[12px] border border-border bg-surface px-6 py-10 shadow-sm sm:px-14 sm:py-14">
            <EditorContent editor={editor} />
          </div>
        </div>
      </div>

      {/* Bottom Status Bar */}
      <div className="flex shrink-0 items-center justify-between gap-4 border-t border-border bg-surface px-4 py-1.5 text-[12px] text-ink-secondary">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setOutlineOpen((open) => !open)}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-[4px] px-1.5 py-0.5 font-medium transition-colors',
              outlineOpen ? 'bg-muted text-ink' : 'text-ink-secondary hover:bg-muted hover:text-ink',
            )}
          >
            <ListTree className="h-3.5 w-3.5" strokeWidth={1.75} />
            Outline
          </button>
          <span className="hidden text-ink-tertiary sm:inline">
            {documentTitle || 'Untitled Document'}
          </span>
        </div>

        <div className="flex items-center gap-4 font-mono text-[12px] tabular-nums text-ink-secondary">
          <span>
            {stats.words} {stats.words === 1 ? 'word' : 'words'}
          </span>
          <span className="hidden sm:inline">{stats.characters} chars</span>
          <span>{stats.readingMinutes} min read</span>
        </div>
      </div>
    </div>
  );
}

export default DocEditor;
