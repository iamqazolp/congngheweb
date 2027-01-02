import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  BookmarkPlus,
  CheckCircle2,
  CloudOff,
  Copy,
  Download,
  History,
  Keyboard,
  Loader2,
  MessageSquare,
  MessageSquareText,
  Paperclip,
  Play,
  RefreshCw,
  Share2,
} from 'lucide-react';
import {
  canEdit,
  type ChatMessage,
  type DocumentComment,
  type DocumentRecord,
  type Role,
  type RoomEvent,
  type UserSummary,
} from '@collabstudio/shared';
import { api } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { useYjsRoom, type ConnectionStatus } from '@/lib/yjs-client';
import { DocEditor } from '@/editors/doc/DocEditor';
import { PptxEditor } from '@/editors/pptx/PptxEditor';
import { WhiteboardEditor } from '@/editors/whiteboard/WhiteboardEditor';
import type { EditorExportHandle } from '@/editors/types';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { Dropdown, type DropdownItem } from '@/components/ui/Dropdown';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { DocTypeBadge, ROLE_LABELS } from '@/components/studio/DocTypeBadge';
import { ShareModal } from '@/components/studio/ShareModal';
import { ChatDrawer } from '@/components/studio/ChatDrawer';
import { CommentsDrawer } from '@/components/studio/CommentsDrawer';
import { FilesDrawer } from '@/components/studio/FilesDrawer';
import { HistoryDrawer } from '@/components/studio/HistoryDrawer';
import { NotificationBell } from '@/components/studio/NotificationBell';
import { cn } from '@/lib/utils';

type ActiveDrawer = 'chat' | 'comments' | 'files' | 'history' | null;

function downloadTextFile(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function SyncStatusPill({
  status,
  synced,
  saving,
  offlineReady,
}: {
  status: ConnectionStatus;
  synced: boolean;
  saving: boolean;
  offlineReady: boolean;
}) {
  let label = 'Syncing';
  let toneClass = 'bg-muted text-ink-secondary border-border';
  let Icon = RefreshCw;

  if (status === 'connected' && synced && saving) {
    label = 'Saving';
    toneClass = 'bg-brand-soft text-brand border-brand/20';
    Icon = RefreshCw;
  } else if (status === 'connected' && synced) {
    label = 'Synced';
    toneClass = 'bg-success-soft text-success border-success/20';
    Icon = CheckCircle2;
  } else if (status === 'connected' || status === 'connecting') {
    label = 'Syncing';
    toneClass = 'bg-brand-soft text-brand border-brand/20';
    Icon = RefreshCw;
  } else if (status === 'reconnecting') {
    label = 'Reconnecting';
    toneClass = 'bg-warning-soft text-warning border-warning/20';
    Icon = RefreshCw;
  } else {
    label = offlineReady ? 'Offline — saved locally' : 'Offline';
    toneClass = 'bg-warning-soft text-warning border-warning/20';
    Icon = CloudOff;
  }

  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tracking-[0.02em]',
        toneClass,
      )}
    >
      <Icon className="h-3 w-3 shrink-0" strokeWidth={2} />
      <span className="hidden sm:inline">{label}</span>
    </span>
  );
}

function EditorRoom({
  doc,
  role: initialRole,
  owner,
  shareToken,
  onDocChange,
  onRoleChange,
  onReloadMeta,
}: {
  doc: DocumentRecord;
  role: Role;
  owner: UserSummary | null;
  shareToken: string | null;
  onDocChange: (next: DocumentRecord) => void;
  onRoleChange: (next: Role) => void;
  onReloadMeta: () => Promise<void>;
}) {
  const { user, token } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const exportRef = useRef<EditorExportHandle | null>(null);

  const [role, setRole] = useState<Role>(initialRole);
  const [titleDraft, setTitleDraft] = useState(doc.title);
  const [savingTitle, setSavingTitle] = useState(false);

  const location = useLocation();
  const [copying, setCopying] = useState(false);
  const [activeDrawer, setActiveDrawer] = useState<ActiveDrawer>(() =>
    (location.state as { openFiles?: boolean } | null)?.openFiles ? 'files' : null,
  );
  const [shareOpen, setShareOpen] = useState(false);

  // Room Chat state
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loadingChat, setLoadingChat] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);

  // Inline Comments state
  const [comments, setComments] = useState<DocumentComment[]>([]);
  const [loadingComments, setLoadingComments] = useState(false);
  const [commentAnchor, setCommentAnchor] = useState<string>('');

  // Save as Template modal state
  const [saveTplOpen, setSaveTplOpen] = useState(false);
  const [tplTitle, setTplTitle] = useState('');
  const [tplDesc, setTplDesc] = useState('');
  const [savingTpl, setSavingTpl] = useState(false);

  const [filesVersion, setFilesVersion] = useState(0);
  const activeDrawerRef = useRef<ActiveDrawer>(null);
  activeDrawerRef.current = activeDrawer;

  const loadComments = useCallback(async () => {
    setLoadingComments(true);
    try {
      const res = await api.listComments(doc.id, shareToken);
      setComments(res.comments ?? []);
    } catch {
      // Ignore if unavailable
    } finally {
      setLoadingComments(false);
    }
  }, [doc.id, shareToken]);

  useEffect(() => {
    setRole(initialRole);
  }, [initialRole]);

  useEffect(() => {
    setTitleDraft(doc.title);
  }, [doc.title]);

  const appendUniqueMessage = useCallback((msg: ChatMessage) => {
    setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
  }, []);

  const handleRoomEvent = useCallback(
    (event: RoomEvent) => {
      if (event.type === 'chat_message') {
        appendUniqueMessage(event.message);
        if (activeDrawerRef.current !== 'chat' && event.message.userId !== user?.id) {
          setUnreadCount((c) => c + 1);
        }
      } else if (event.type === 'document_renamed') {
        setTitleDraft(event.title);
        onDocChange({ ...doc, title: event.title });
        if (event.updatedBy !== user?.id) {
          toast({
            tone: 'info',
            title: 'File renamed',
            description: `Title updated to "${event.title}".`,
          });
        }
      } else if (event.type === 'role_changed') {
        if (event.userId === user?.id) {
          if (!event.role) {
            toast({
              tone: 'danger',
              title: 'Access revoked',
              description: 'You no longer have access to this file.',
            });
            navigate('/', { replace: true });
          } else {
            setRole(event.role);
            onRoleChange(event.role);
            toast({
              tone: 'info',
              title: 'Permissions updated',
              description: `Your role is now ${ROLE_LABELS[event.role]}.`,
            });
          }
        }
      } else if (event.type === 'snapshot_restored') {
        toast({
          tone: 'info',
          title: 'Version restored',
          description: event.whileAway
            ? `${event.restoredByName} restored "${event.label}" while you were away. This device now shows that version.`
            : `${event.restoredByName} restored "${event.label}".`,
        });
      } else if (event.type === 'document_deleted') {
        toast({
          tone: 'danger',
          title: 'File deleted',
          description: 'The owner permanently deleted this file.',
        });
        navigate('/', { replace: true });
      } else if (event.type === 'files_updated') {
        setFilesVersion((v) => v + 1);
      } else if (event.type === 'comment_updated') {
        void loadComments();
      }
    },
    [appendUniqueMessage, doc, loadComments, navigate, onDocChange, onRoleChange, toast, user?.id],
  );

  const { ydoc, provider, status, synced, saving, offlineReady, collaborators } = useYjsRoom({
    documentId: doc.id,
    token,
    shareToken,
    user: {
      id: user?.id ?? 'anonymous',
      name: user?.displayName ?? 'Collaborator',
      color: user?.avatarColor ?? '#1D4ED8',
    },
    role,
    onRoomEvent: handleRoomEvent,
  });

  // Load initial chat messages & comments
  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoadingChat(true);
      try {
        const res = await api.listChat(doc.id, shareToken);
        if (!cancelled) setMessages(res.messages ?? []);
      } catch {
        // Ignore if unavailable
      } finally {
        if (!cancelled) setLoadingChat(false);
      }
    })();
    void loadComments();
    return () => {
      cancelled = true;
    };
  }, [doc.id, shareToken, loadComments]);

  const userCanEdit = canEdit(role);

  const commitTitle = async () => {
    const trimmed = titleDraft.trim();
    if (!userCanEdit) {
      setTitleDraft(doc.title);
      return;
    }
    if (!trimmed) {
      setTitleDraft(doc.title);
      return;
    }
    if (trimmed === doc.title) return;
    setSavingTitle(true);
    try {
      const res = await api.updateDocument(doc.id, { title: trimmed });
      onDocChange({ ...doc, ...res.document });
      toast({ tone: 'success', title: 'Title updated' });
    } catch (err) {
      setTitleDraft(doc.title);
      toast({
        tone: 'danger',
        title: 'Could not rename file',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSavingTitle(false);
    }
  };

  const toggleDrawer = (drawer: Exclude<ActiveDrawer, null>) => {
    setActiveDrawer((prev) => {
      const next = prev === drawer ? null : drawer;
      if (next === 'chat') setUnreadCount(0);
      if (next === 'comments') {
        const selected = exportRef.current?.getSelectedText?.() ?? '';
        setCommentAnchor(selected);
        void loadComments();
      }
      return next;
    });
  };

  const handleSaveAsTemplate = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = tplTitle.trim();
    if (!trimmed) return;
    setSavingTpl(true);
    try {
      await api.saveDocumentAsTemplate(doc.id, {
        title: trimmed,
        description: tplDesc.trim(),
        orgId: doc.orgId ?? null,
      });
      setSaveTplOpen(false);
      toast({
        tone: 'success',
        title: 'Template saved',
        description: `"${trimmed}" is now available in Create New File.`,
      });
    } catch (err) {
      toast({
        tone: 'danger',
        title: 'Could not save template',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSavingTpl(false);
    }
  };

  const openCommentsCount = useMemo(
    () => comments.filter((c) => !c.parentId && !c.resolvedAt).length,
    [comments],
  );

  const handleMakeCopy = async () => {
    setCopying(true);
    try {
      const res = await api.duplicateDocument(doc.id, shareToken);
      toast({ tone: 'success', title: `Created "${res.document.title}"` });
      navigate(`/doc/${encodeURIComponent(res.document.id)}`);
    } catch (err) {
      toast({
        tone: 'danger',
        title: 'Could not make a copy',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setCopying(false);
    }
  };

  const safeSlug = useMemo(
    () =>
      doc.title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'collabstudio-file',
    [doc.title],
  );

  const exportItems = useMemo<DropdownItem[]>(() => {
    const saveTemplateItem: DropdownItem = {
      id: 'save-template',
      label: 'Save as Template…',
      icon: <BookmarkPlus className="h-3.5 w-3.5" />,
      dividerBefore: true,
      onSelect: () => {
        setTplTitle(`${doc.title} Template`.slice(0, 80));
        setTplDesc('');
        setSaveTplOpen(true);
      },
    };

    if (doc.type === 'doc') {
      return [
        {
          id: 'docx',
          label: 'Export Word (.docx)',
          onSelect: async () => {
            try {
              if (!exportRef.current?.exportDocx) {
                toast({ tone: 'warning', title: 'DOCX export unavailable yet' });
                return;
              }
              await exportRef.current.exportDocx();
              toast({ tone: 'success', title: 'Exported Word (.docx)' });
            } catch (err) {
              toast({
                tone: 'danger',
                title: 'Export failed',
                description: err instanceof Error ? err.message : undefined,
              });
            }
          },
        },
        {
          id: 'md',
          label: 'Export Markdown (.md)',
          onSelect: () => {
            const md = exportRef.current?.exportMarkdown?.();
            if (md !== undefined) {
              downloadTextFile(`${safeSlug}.md`, md, 'text/markdown;charset=utf-8');
              toast({ tone: 'success', title: 'Exported Markdown' });
            } else {
              toast({ tone: 'warning', title: 'Markdown export unavailable yet' });
            }
          },
        },
        {
          id: 'html',
          label: 'Export HTML (.html)',
          onSelect: () => {
            const html = exportRef.current?.exportHtml?.();
            if (html !== undefined) {
              downloadTextFile(`${safeSlug}.html`, html, 'text/html;charset=utf-8');
              toast({ tone: 'success', title: 'Exported HTML' });
            } else {
              toast({ tone: 'warning', title: 'HTML export unavailable yet' });
            }
          },
        },
        {
          id: 'print',
          label: 'Print / Save PDF',
          dividerBefore: true,
          onSelect: () => window.print(),
        },
        saveTemplateItem,
      ];
    }

    if (doc.type === 'pptx') {
      return [
        {
          id: 'pptx',
          label: 'Export PowerPoint (.pptx)',
          onSelect: async () => {
            try {
              if (!exportRef.current?.exportPptx) {
                toast({ tone: 'warning', title: 'PPTX export unavailable yet' });
                return;
              }
              await exportRef.current.exportPptx();
              toast({ tone: 'success', title: 'Exported .pptx deck' });
            } catch (err) {
              toast({
                tone: 'danger',
                title: 'Export failed',
                description: err instanceof Error ? err.message : undefined,
              });
            }
          },
        },
        saveTemplateItem,
      ];
    }

    return [
      {
        id: 'png',
        label: 'Export Image (.png)',
        onSelect: async () => {
          try {
            if (!exportRef.current?.exportPng) {
              toast({ tone: 'warning', title: 'PNG export unavailable yet' });
              return;
            }
            await exportRef.current.exportPng();
            toast({ tone: 'success', title: 'Exported PNG' });
          } catch (err) {
            toast({
              tone: 'danger',
              title: 'Export failed',
              description: err instanceof Error ? err.message : undefined,
            });
          }
        },
      },
      {
        id: 'svg',
        label: 'Export Vector (.svg)',
        onSelect: async () => {
          try {
            if (!exportRef.current?.exportSvg) {
              toast({ tone: 'warning', title: 'SVG export unavailable yet' });
              return;
            }
            await exportRef.current.exportSvg();
            toast({ tone: 'success', title: 'Exported SVG' });
          } catch (err) {
            toast({
              tone: 'danger',
              title: 'Export failed',
              description: err instanceof Error ? err.message : undefined,
            });
          }
        },
      },
      saveTemplateItem,
    ];
  }, [doc.title, doc.type, safeSlug, toast]);

  const visibleCollaborators = collaborators.slice(0, 4);
  const overflowCount = Math.max(0, collaborators.length - visibleCollaborators.length);

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-canvas text-ink">
      {/* 56px Top Studio Header */}
      <header className="z-20 flex h-14 shrink-0 items-center justify-between gap-2 border-b border-border bg-surface px-3 sm:gap-3 sm:px-4">
        {/* Left: Back + Type badge + Inline Title + Status */}
        <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-2.5">
          <Link to="/" aria-label="Back to workspace">
            <Button variant="ghost" size="icon" title="Back to workspace">
              <ArrowLeft className="h-4 w-4" />
            </Button>
          </Link>

          <DocTypeBadge type={doc.type} compact className="hidden sm:inline-flex" />

          <input
            type="text"
            value={titleDraft}
            readOnly={!userCanEdit}
            disabled={savingTitle}
            aria-label="Document title"
            onChange={(e) => setTitleDraft(e.target.value)}
            onBlur={() => void commitTitle()}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.currentTarget.blur();
              } else if (e.key === 'Escape') {
                setTitleDraft(doc.title);
                e.currentTarget.blur();
              }
            }}
            className={cn(
              'h-8 min-w-0 max-w-[180px] flex-1 truncate rounded-sm border border-transparent bg-transparent px-1.5 font-display text-[15px] font-semibold text-ink sm:max-w-xs sm:text-[16px]',
              userCanEdit
                ? 'hover:border-border focus:border-brand focus:bg-canvas focus:outline-none'
                : 'cursor-default',
            )}
          />

          <SyncStatusPill
            status={status}
            synced={synced}
            saving={saving}
            offlineReady={offlineReady}
          />
        </div>

        {/* Right: Collaborators + Present + Export + History + Chat + Share */}
        <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
          {/* Online collaborators avatar stack */}
          {visibleCollaborators.length > 0 && (
            <div className="mr-1 hidden items-center -space-x-1.5 md:flex">
              {visibleCollaborators.map((collab) => (
                <Avatar
                  key={collab.clientId}
                  name={collab.name}
                  color={collab.color}
                  size="sm"
                  ring
                  title={`${collab.name}${collab.role ? ` (${ROLE_LABELS[collab.role]})` : ''}`}
                />
              ))}
              {overflowCount > 0 && (
                <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-muted font-mono text-[11px] font-semibold text-ink-secondary ring-2 ring-surface">
                  +{overflowCount}
                </span>
              )}
            </div>
          )}

          {doc.type === 'pptx' && (
            <Button
              variant="outline"
              size="sm"
              className="hidden sm:inline-flex"
              leftIcon={<Play className="h-3.5 w-3.5" />}
              onClick={() => exportRef.current?.presentFullscreen?.()}
            >
              Present
            </Button>
          )}

          <Dropdown
            align="right"
            trigger={
              <Button
                variant="outline"
                size="sm"
                leftIcon={<Download className="h-3.5 w-3.5" />}
              >
                <span className="hidden sm:inline">Export</span>
              </Button>
            }
            items={exportItems}
          />

          <Button
            variant="ghost"
            size="icon"
            title="Keyboard shortcuts (?)"
            aria-label="Keyboard shortcuts"
            className="hidden md:inline-flex"
            onClick={() => window.dispatchEvent(new Event('collab:open-shortcuts'))}
          >
            <Keyboard className="h-4 w-4" />
          </Button>

          <NotificationBell />

          <Button
            variant={activeDrawer === 'history' ? 'secondary' : 'ghost'}
            size="icon"
            title="Version history"
            aria-label="Version history"
            aria-pressed={activeDrawer === 'history'}
            onClick={() => toggleDrawer('history')}
          >
            <History className="h-4 w-4" />
          </Button>

          <Button
            variant="ghost"
            size="icon"
            title="Make a copy"
            aria-label="Make a copy"
            loading={copying}
            onClick={() => void handleMakeCopy()}
          >
            <Copy className="h-4 w-4" />
          </Button>

          <Button
            variant={activeDrawer === 'files' ? 'secondary' : 'ghost'}
            size="icon"
            title="Files"
            aria-label="Files"
            aria-pressed={activeDrawer === 'files'}
            onClick={() => toggleDrawer('files')}
          >
            <Paperclip className="h-4 w-4" />
          </Button>

          <button
            type="button"
            title="Inline comments"
            aria-label={`Comments${openCommentsCount > 0 ? ` (${openCommentsCount} open)` : ''}`}
            aria-pressed={activeDrawer === 'comments'}
            onClick={() => toggleDrawer('comments')}
            className={cn(
              'relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-sm transition-colors',
              'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand',
              activeDrawer === 'comments'
                ? 'bg-muted text-ink'
                : 'text-ink-secondary hover:bg-muted hover:text-ink',
            )}
          >
            <MessageSquareText className="h-4 w-4" />
            {openCommentsCount > 0 && (
              <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-600 px-1 font-mono text-[10px] font-semibold leading-none text-white">
                {openCommentsCount > 9 ? '9+' : openCommentsCount}
              </span>
            )}
          </button>

          <button
            type="button"
            title="Room chat"
            aria-label={`Room chat${unreadCount > 0 ? ` (${unreadCount} unread)` : ''}`}
            aria-pressed={activeDrawer === 'chat'}
            onClick={() => toggleDrawer('chat')}
            className={cn(
              'relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-sm transition-colors',
              'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand',
              activeDrawer === 'chat'
                ? 'bg-muted text-ink'
                : 'text-ink-secondary hover:bg-muted hover:text-ink',
            )}
          >
            <MessageSquare className="h-4 w-4" />
            {unreadCount > 0 && (
              <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-brand px-1 font-mono text-[11px] font-semibold leading-none text-white">
                {unreadCount > 9 ? '9+' : unreadCount}
              </span>
            )}
          </button>

          <Button
            variant="primary"
            size="sm"
            leftIcon={<Share2 className="h-3.5 w-3.5" />}
            onClick={() => setShareOpen(true)}
          >
            <span className="hidden sm:inline">Share</span>
          </Button>
        </div>
      </header>

      {/* Main Editor Canvas */}
      <main
        className={cn(
          'relative min-h-0 flex-1 overflow-auto transition-[padding] duration-200',
          activeDrawer && 'lg:pr-[340px]',
        )}
      >
        {doc.type === 'doc' && (
          <DocEditor
            ydoc={ydoc}
            provider={provider}
            role={role}
            documentTitle={doc.title}
            onExportRef={exportRef}
          />
        )}
        {doc.type === 'pptx' && (
          <PptxEditor
            ydoc={ydoc}
            provider={provider}
            role={role}
            documentTitle={doc.title}
            onExportRef={exportRef}
          />
        )}
        {doc.type === 'whiteboard' && (
          <WhiteboardEditor
            ydoc={ydoc}
            provider={provider}
            role={role}
            documentTitle={doc.title}
            onExportRef={exportRef}
          />
        )}
      </main>

      {/* Drawers */}
      <CommentsDrawer
        open={activeDrawer === 'comments'}
        onClose={() => setActiveDrawer(null)}
        documentId={doc.id}
        role={role}
        currentUserId={user?.id ?? ''}
        shareToken={shareToken}
        comments={comments}
        loading={loadingComments}
        defaultAnchorLabel={commentAnchor}
        onChanged={() => void loadComments()}
      />

      <ChatDrawer
        open={activeDrawer === 'chat'}
        onClose={() => setActiveDrawer(null)}
        documentId={doc.id}
        role={role}
        shareToken={shareToken}
        messages={messages}
        loading={loadingChat}
        onMessageSent={appendUniqueMessage}
      />

      <FilesDrawer
        open={activeDrawer === 'files'}
        onClose={() => setActiveDrawer(null)}
        documentId={doc.id}
        role={role}
        isGuest={user?.isGuest ?? true}
        shareToken={shareToken}
        version={filesVersion}
      />
      <HistoryDrawer
        open={activeDrawer === 'history'}
        onClose={() => setActiveDrawer(null)}
        documentId={doc.id}
        role={role}
        shareToken={shareToken}
      />

      {/* Save as Custom Template Modal */}
      <Modal
        open={saveTplOpen}
        onClose={() => setSaveTplOpen(false)}
        title="Save as Reusable Template"
        description="Capture the current document content so you or your team can start new files from it."
        size="sm"
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setSaveTplOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              loading={savingTpl}
              type="submit"
              form="save-template-form"
            >
              Save template
            </Button>
          </>
        }
      >
        <form id="save-template-form" onSubmit={handleSaveAsTemplate} className="flex flex-col gap-4">
          <Input
            label="Template name"
            value={tplTitle}
            onChange={(e) => setTplTitle(e.target.value)}
            maxLength={80}
            autoFocus
            required
          />
          <Input
            label="Description (optional)"
            value={tplDesc}
            onChange={(e) => setTplDesc(e.target.value)}
            maxLength={240}
            placeholder="e.g. Standard weekly engineering review"
          />
        </form>
      </Modal>

      {/* Share Modal */}
      {user && (
        <ShareModal
          open={shareOpen}
          onClose={() => setShareOpen(false)}
          document={doc}
          currentRole={role}
          currentUserId={user.id}
          owner={owner}
          onDocumentUpdated={(updated) => onDocChange({ ...doc, ...updated })}
          onOwnershipTransferred={() => void onReloadMeta()}
        />
      )}
    </div>
  );
}

export function EditorPage() {
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const shareToken = searchParams.get('shareToken');

  const [doc, setDoc] = useState<DocumentRecord | null>(null);
  const [role, setRole] = useState<Role>('viewer');
  const [owner, setOwner] = useState<UserSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadMetadata = useCallback(async () => {
    if (!id) {
      setError('Missing document ID.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await api.getDocument(id, shareToken);
      setDoc(res.document);
      setRole(res.role);
      setOwner(res.owner ?? null);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'You do not have permission to open this file, or it no longer exists.',
      );
    } finally {
      setLoading(false);
    }
  }, [id, shareToken]);

  useEffect(() => {
    void loadMetadata();
  }, [loadMetadata]);

  if (loading) {
    return (
      <div className="flex h-screen flex-col items-center justify-center bg-canvas text-ink-secondary">
        <Loader2 className="h-6 w-6 animate-spin text-brand" />
        <p className="mt-3 text-[14px]">Opening workspace room…</p>
      </div>
    );
  }

  if (error || !doc) {
    return (
      <div className="flex h-screen items-center justify-center bg-canvas px-6">
        <div className="w-full max-w-md rounded-lg border border-border bg-surface p-8 text-center shadow-sm">
          <AlertCircle className="mx-auto h-8 w-8 text-danger" strokeWidth={1.75} />
          <h1 className="mt-4 font-display text-[22px] font-bold text-ink">
            Unable to open file
          </h1>
          <p className="mt-2 text-[14px] text-ink-secondary">{error}</p>
          <Link to="/" className="mt-6 inline-flex">
            <Button variant="primary" size="md">
              Back to workspace
            </Button>
          </Link>
        </div>
      </div>
    );
  }

  return (
    <EditorRoom
      doc={doc}
      role={role}
      owner={owner}
      shareToken={shareToken}
      onDocChange={setDoc}
      onRoleChange={setRole}
      onReloadMeta={loadMetadata}
    />
  );
}
