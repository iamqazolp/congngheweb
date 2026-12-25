import { useMemo, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  CornerDownRight,
  Lock,
  MessageSquareText,
  Quote,
  RotateCcw,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { canComment, canEdit, type DocumentComment, type Role } from '@collabstudio/shared';
import { api } from '@/lib/api';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';
import { useI18n } from '@/context/I18nContext';
import { formatRelativeTime } from '@/lib/utils';

export interface CommentsDrawerProps {
  open: boolean;
  onClose: () => void;
  documentId: string;
  role: Role;
  currentUserId: string;
  shareToken?: string | null;
  comments: DocumentComment[];
  loading: boolean;
  defaultAnchorLabel?: string | null;
  onChanged: () => void;
}

export function CommentsDrawer({
  open,
  onClose,
  documentId,
  role,
  currentUserId,
  shareToken,
  comments,
  loading,
  defaultAnchorLabel,
  onChanged,
}: CommentsDrawerProps) {
  const { toast } = useToast();
  const { t } = useI18n();
  const [filter, setFilter] = useState<'open' | 'resolved'>('open');
  const [draft, setDraft] = useState('');
  const [anchorDraft, setAnchorDraft] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [replyingToId, setReplyingToId] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState('');
  const [submittingReply, setSubmittingReply] = useState(false);

  const allowComment = canComment(role);
  const allowResolveAny = canEdit(role);

  const { roots, repliesByParent, openCount, resolvedCount } = useMemo(() => {
    const replies = new Map<string, DocumentComment[]>();
    const rootItems: DocumentComment[] = [];

    for (const c of comments) {
      if (c.parentId) {
        const list = replies.get(c.parentId) ?? [];
        list.push(c);
        replies.set(c.parentId, list);
      } else {
        rootItems.push(c);
      }
    }

    const openItems = rootItems.filter((r) => !r.resolvedAt);
    const resolvedItems = rootItems.filter((r) => Boolean(r.resolvedAt));
    return {
      roots: filter === 'open' ? openItems : resolvedItems,
      repliesByParent: replies,
      openCount: openItems.length,
      resolvedCount: resolvedItems.length,
    };
  }, [comments, filter]);

  if (!open) return null;

  const handleCreateRoot = async (e: FormEvent) => {
    e.preventDefault();
    const content = draft.trim();
    if (!content || !allowComment) return;
    setSubmitting(true);
    try {
      const anchor = (anchorDraft.trim() || defaultAnchorLabel?.trim() || '').slice(0, 140);
      await api.createComment(
        documentId,
        {
          content,
          anchorLabel: anchor || null,
        },
        shareToken,
      );
      setDraft('');
      setAnchorDraft('');
      setFilter('open');
      onChanged();
    } catch (err) {
      toast({
        tone: 'danger',
        title: 'Could not add comment',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateReply = async (parentId: string) => {
    const content = replyDraft.trim();
    if (!content || !allowComment) return;
    setSubmittingReply(true);
    try {
      await api.createComment(documentId, { content, parentId }, shareToken);
      setReplyDraft('');
      setReplyingToId(null);
      onChanged();
    } catch (err) {
      toast({
        tone: 'danger',
        title: 'Could not send reply',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSubmittingReply(false);
    }
  };

  const handleToggleResolve = async (comment: DocumentComment) => {
    try {
      await api.resolveComment(documentId, comment.id, {
        resolved: !comment.resolvedAt,
      });
      onChanged();
    } catch (err) {
      toast({
        tone: 'danger',
        title: 'Could not update comment status',
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const handleDelete = async (commentId: string) => {
    try {
      await api.deleteComment(documentId, commentId);
      onChanged();
    } catch (err) {
      toast({
        tone: 'danger',
        title: 'Could not delete comment',
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  return (
    <aside
      aria-label={t('comments.title')}
      className="fixed inset-y-14 right-0 z-30 flex w-full max-w-[360px] flex-col border-l border-border bg-surface shadow-lg"
    >
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-border px-4">
        <div className="flex items-center gap-2">
          <MessageSquareText className="h-4 w-4 text-ink-secondary" strokeWidth={1.75} />
          <h2 className="font-display text-[15px] font-semibold text-ink">{t('comments.title')}</h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close comments"
          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-sm text-ink-secondary hover:bg-muted hover:text-ink"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Filter Tabs */}
      <div className="flex shrink-0 border-b border-border px-4">
        <button
          type="button"
          onClick={() => setFilter('open')}
          className={`flex-1 cursor-pointer border-b-2 py-2.5 text-[12.5px] font-medium transition-colors ${
            filter === 'open'
              ? 'border-brand text-brand'
              : 'border-transparent text-ink-secondary hover:text-ink'
          }`}
        >
          {t('comments.open')} ({openCount})
        </button>
        <button
          type="button"
          onClick={() => setFilter('resolved')}
          className={`flex-1 cursor-pointer border-b-2 py-2.5 text-[12.5px] font-medium transition-colors ${
            filter === 'resolved'
              ? 'border-brand text-brand'
              : 'border-transparent text-ink-secondary hover:text-ink'
          }`}
        >
          {t('comments.resolved')} ({resolvedCount})
        </button>
      </div>

      {/* Thread List */}
      <div className="flex-1 overflow-y-auto px-4 py-4">
        {loading ? (
          <p className="text-[13px] text-ink-secondary">Loading comments…</p>
        ) : roots.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 text-center">
            <MessageSquareText className="h-6 w-6 text-ink-tertiary" strokeWidth={1.5} />
            <p className="mt-3 text-[14px] font-medium text-ink">
              {filter === 'open' ? 'No open comments' : 'No resolved comments'}
            </p>
            <p className="mt-1 text-[13px] text-ink-secondary">{t('comments.empty')}</p>
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {roots.map((thread) => {
              const replies = repliesByParent.get(thread.id) ?? [];
              const canResolve = allowResolveAny || thread.userId === currentUserId;
              const canDelete = allowResolveAny || thread.userId === currentUserId;

              return (
                <li key={thread.id} className="py-4 first:pt-0 last:pb-0">
                  {thread.anchorLabel && (
                    <div className="mb-2 flex items-start gap-1.5 rounded-sm bg-muted px-2.5 py-1.5 text-[12px] text-ink-secondary">
                      <Quote className="mt-0.5 h-3 w-3 shrink-0 text-ink-tertiary" />
                      <span className="line-clamp-2 italic">“{thread.anchorLabel}”</span>
                    </div>
                  )}

                  <div className="flex items-start gap-2.5">
                    <Avatar
                      name={thread.user.displayName}
                      color={thread.user.avatarColor}
                      size="sm"
                      className="mt-0.5"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-[13px] font-semibold text-ink">
                          {thread.user.displayName}
                        </span>
                        <time className="shrink-0 font-mono text-[11px] tabular-nums text-ink-tertiary">
                          {formatRelativeTime(thread.createdAt)}
                        </time>
                      </div>
                      <p className="mt-1 whitespace-pre-wrap break-words text-[13.5px] leading-snug text-ink-secondary">
                        {thread.content}
                      </p>

                      {/* Actions */}
                      <div className="mt-2 flex flex-wrap items-center gap-3 text-[12px]">
                        {allowComment && !thread.resolvedAt && (
                          <button
                            type="button"
                            onClick={() => {
                              setReplyingToId(replyingToId === thread.id ? null : thread.id);
                              setReplyDraft('');
                            }}
                            className="inline-flex cursor-pointer items-center gap-1 font-medium text-ink-secondary hover:text-brand"
                          >
                            <CornerDownRight className="h-3 w-3" />
                            <span>{t('comments.reply')}</span>
                          </button>
                        )}
                        {canResolve && (
                          <button
                            type="button"
                            onClick={() => void handleToggleResolve(thread)}
                            className="inline-flex cursor-pointer items-center gap-1 font-medium text-ink-secondary hover:text-success"
                          >
                            {thread.resolvedAt ? (
                              <>
                                <RotateCcw className="h-3 w-3" />
                                <span>{t('comments.reopen')}</span>
                              </>
                            ) : (
                              <>
                                <CheckCircle2 className="h-3 w-3" />
                                <span>{t('comments.resolve')}</span>
                              </>
                            )}
                          </button>
                        )}
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => void handleDelete(thread.id)}
                            aria-label="Delete comment"
                            className="inline-flex cursor-pointer items-center gap-1 text-ink-tertiary hover:text-danger"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        )}
                      </div>

                      {/* Replies */}
                      {replies.length > 0 && (
                        <ul className="mt-3 space-y-2.5 border-l-2 border-border pl-3">
                          {replies.map((reply) => (
                            <li key={reply.id} className="flex items-start gap-2">
                              <Avatar
                                name={reply.user.displayName}
                                color={reply.user.avatarColor}
                                size="xs"
                                className="mt-0.5"
                              />
                              <div className="min-w-0 flex-1">
                                <div className="flex items-baseline justify-between gap-2">
                                  <span className="truncate text-[12.5px] font-semibold text-ink">
                                    {reply.user.displayName}
                                  </span>
                                  <time className="shrink-0 font-mono text-[10.5px] tabular-nums text-ink-tertiary">
                                    {formatRelativeTime(reply.createdAt)}
                                  </time>
                                </div>
                                <p className="mt-0.5 whitespace-pre-wrap break-words text-[13px] leading-snug text-ink-secondary">
                                  {reply.content}
                                </p>
                              </div>
                            </li>
                          ))}
                        </ul>
                      )}

                      {/* Inline Reply Box */}
                      {replyingToId === thread.id && (
                        <div className="mt-2.5 flex items-center gap-1.5">
                          <input
                            type="text"
                            value={replyDraft}
                            onChange={(e) => setReplyDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && !e.shiftKey) {
                                e.preventDefault();
                                void handleCreateReply(thread.id);
                              }
                            }}
                            placeholder="Write a reply…"
                            className="h-8 flex-1 rounded-sm border border-border bg-surface px-2.5 text-[12.5px] text-ink placeholder:text-ink-tertiary focus:border-brand focus:outline-none"
                          />
                          <Button
                            type="button"
                            variant="primary"
                            size="sm"
                            loading={submittingReply}
                            disabled={!replyDraft.trim()}
                            onClick={() => void handleCreateReply(thread.id)}
                          >
                            Send
                          </Button>
                        </div>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* New Comment Composer */}
      <div className="shrink-0 border-t border-border bg-canvas/50 p-3">
        {allowComment ? (
          <form onSubmit={handleCreateRoot} className="flex flex-col gap-2">
            {(defaultAnchorLabel || anchorDraft) && (
              <input
                type="text"
                value={anchorDraft || defaultAnchorLabel || ''}
                onChange={(e) => setAnchorDraft(e.target.value)}
                placeholder="Context / quoted selection (optional)"
                maxLength={140}
                className="h-7 rounded-sm border border-border bg-muted/60 px-2.5 text-[12px] italic text-ink-secondary focus:border-brand focus:outline-none"
              />
            )}
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder={t('comments.placeholder')}
                maxLength={2000}
                className="h-9 flex-1 rounded-sm border border-border bg-surface px-3 text-[13px] text-ink placeholder:text-ink-tertiary focus:border-brand focus:outline-2 focus:outline-offset-0 focus:outline-brand/20"
              />
              <Button
                type="submit"
                variant="primary"
                size="icon"
                loading={submitting}
                disabled={!draft.trim()}
                aria-label="Post comment"
              >
                <Send className="h-3.5 w-3.5" />
              </Button>
            </div>
          </form>
        ) : (
          <div className="flex items-center gap-2 px-1 py-1.5 text-[12px] text-ink-secondary">
            <Lock className="h-3.5 w-3.5 shrink-0 text-ink-tertiary" />
            <span>Viewers have read-only access to comments.</span>
          </div>
        )}
      </div>
    </aside>
  );
}
