import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Lock, MessageSquare, Send, X } from 'lucide-react';
import { canComment, type ChatMessage, type Role } from '@collabstudio/shared';
import { api } from '@/lib/api';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';
import { formatTime } from '@/lib/utils';

export interface ChatDrawerProps {
  open: boolean;
  onClose: () => void;
  documentId: string;
  role: Role;
  shareToken?: string | null;
  messages: ChatMessage[];
  loading: boolean;
  onMessageSent: (msg: ChatMessage) => void;
}

export function ChatDrawer({
  open,
  onClose,
  documentId,
  role,
  shareToken,
  messages,
  loading,
  onMessageSent,
}: ChatDrawerProps) {
  const { toast } = useToast();
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const allowSend = canComment(role);

  useEffect(() => {
    if (open) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [open, messages.length]);

  if (!open) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const content = draft.trim();
    if (!content || !allowSend) return;
    setSending(true);
    try {
      const res = await api.sendChat(documentId, { content }, shareToken);
      setDraft('');
      onMessageSent(res.message);
    } catch (err) {
      toast({
        tone: 'danger',
        title: 'Message failed to send',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSending(false);
    }
  };

  return (
    <aside
      aria-label="Room chat"
      className="fixed inset-y-14 right-0 z-30 flex w-full max-w-[340px] flex-col border-l border-border bg-surface shadow-lg"
    >
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-border px-4">
        <div className="flex items-center gap-2">
          <MessageSquare className="h-4 w-4 text-ink-secondary" strokeWidth={1.75} />
          <h2 className="font-display text-[15px] font-semibold text-ink">Room Chat</h2>
          <span className="font-mono text-[11px] tabular-nums text-ink-tertiary">
            {messages.length}
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close chat"
          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-sm text-ink-secondary hover:bg-muted hover:text-ink"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-4">
        {loading ? (
          <p className="text-[13px] text-ink-secondary">Loading messages…</p>
        ) : messages.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 text-center">
            <MessageSquare className="h-6 w-6 text-ink-tertiary" strokeWidth={1.5} />
            <p className="mt-3 text-[14px] font-medium text-ink">No messages yet</p>
            <p className="mt-1 text-[13px] text-ink-secondary">
              Start a conversation with collaborators in this room.
            </p>
          </div>
        ) : (
          <ul className="flex flex-col gap-4">
            {messages.map((msg) => (
              <li key={msg.id} className="flex items-start gap-2.5">
                <Avatar
                  name={msg.user.displayName}
                  color={msg.user.avatarColor}
                  size="sm"
                  className="mt-0.5"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="truncate text-[13px] font-semibold text-ink">
                      {msg.user.displayName}
                    </span>
                    <time className="shrink-0 font-mono text-[11px] tabular-nums text-ink-tertiary">
                      {formatTime(msg.createdAt)}
                    </time>
                  </div>
                  <p className="mt-0.5 whitespace-pre-wrap break-words text-[14px] leading-snug text-ink-secondary">
                    {msg.content}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
        <div ref={bottomRef} />
      </div>

      <div className="shrink-0 border-t border-border bg-canvas/50 p-3">
        {allowSend ? (
          <form onSubmit={handleSubmit} className="flex items-center gap-2">
            <input
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Write a message…"
              maxLength={2000}
              className="h-9 flex-1 rounded-sm border border-border bg-surface px-3 text-[13px] text-ink placeholder:text-ink-tertiary focus:border-brand focus:outline-2 focus:outline-offset-0 focus:outline-brand/20"
            />
            <Button
              type="submit"
              variant="primary"
              size="icon"
              loading={sending}
              disabled={!draft.trim()}
              aria-label="Send message"
            >
              <Send className="h-3.5 w-3.5" />
            </Button>
          </form>
        ) : (
          <div className="flex items-center gap-2 px-1 py-1.5 text-[12px] text-ink-secondary">
            <Lock className="h-3.5 w-3.5 shrink-0 text-ink-tertiary" />
            <span>Viewers have read-only access to chat.</span>
          </div>
        )}
      </div>
    </aside>
  );
}
