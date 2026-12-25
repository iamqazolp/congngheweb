import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  ArrowRightLeft,
  Check,
  Clock,
  Copy,
  Globe,
  KeyRound,
  Lock,
  RefreshCw,
  Search,
  Trash2,
  UserPlus,
} from 'lucide-react';
import {
  canManagePermissions,
  isOwner as checkIsOwner,
  type DocumentPermission,
  type DocumentRecord,
  type Role,
  type ShareMode,
  type UserSummary,
} from '@collabstudio/shared';
import { api } from '@/lib/api';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { useToast } from '@/components/ui/Toast';
import { ROLE_LABELS } from '@/components/studio/DocTypeBadge';
import { cn } from '@/lib/utils';

type InviteRole = 'editor' | 'commenter' | 'viewer';

export interface ShareModalProps {
  open: boolean;
  onClose: () => void;
  document: DocumentRecord;
  currentRole: Role;
  currentUserId: string;
  owner: UserSummary | null;
  onDocumentUpdated?: (doc: DocumentRecord) => void;
  onOwnershipTransferred?: () => void;
}

const SHARE_MODES: Array<{ value: ShareMode; label: string; icon: typeof Lock }> = [
  { value: 'off', label: 'Off', icon: Lock },
  { value: 'viewer', label: 'Link View', icon: Globe },
  { value: 'editor', label: 'Link Edit', icon: Globe },
];

export function ShareModal({
  open,
  onClose,
  document: doc,
  currentRole,
  currentUserId,
  owner,
  onDocumentUpdated,
  onOwnershipTransferred,
}: ShareModalProps) {
  const { toast } = useToast();
  const [permissions, setPermissions] = useState<DocumentPermission[]>([]);
  const [loadingPerms, setLoadingPerms] = useState(false);

  // Live collaborator search & invite
  const [searchQuery, setSearchQuery] = useState('');
  const [suggestions, setSuggestions] = useState<UserSummary[]>([]);
  const [searching, setSearching] = useState(false);
  const [selectedRole, setSelectedRole] = useState<InviteRole>('editor');
  const [inviting, setInviting] = useState(false);

  // Transfer ownership confirmation inline
  const [transferTarget, setTransferTarget] = useState<UserSummary | null>(null);
  const [transferring, setTransferring] = useState(false);

  // Share link state
  const [shareMode, setShareMode] = useState<ShareMode>(doc.shareMode);
  const [shareToken, setShareToken] = useState<string | null>(doc.shareToken);
  const [shareExpiresAt, setShareExpiresAt] = useState<number | null>(doc.shareExpiresAt ?? null);
  const [shareHasPassword, setShareHasPassword] = useState<boolean>(Boolean(doc.shareHasPassword));
  const [passwordDraft, setPasswordDraft] = useState('');
  const [updatingLink, setUpdatingLink] = useState(false);
  const [copied, setCopied] = useState(false);

  const userIsOwner = checkIsOwner(currentRole);
  const userCanInvite = canManagePermissions(currentRole);

  useEffect(() => {
    setShareMode(doc.shareMode);
    setShareToken(doc.shareToken);
    setShareExpiresAt(doc.shareExpiresAt ?? null);
    setShareHasPassword(Boolean(doc.shareHasPassword));
  }, [doc.shareMode, doc.shareToken, doc.shareExpiresAt, doc.shareHasPassword]);

  const loadPermissions = useCallback(async () => {
    setLoadingPerms(true);
    try {
      const res = await api.listPermissions(doc.id);
      setPermissions(res.permissions);
    } catch (err) {
      toast({
        tone: 'danger',
        title: 'Could not load collaborators',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setLoadingPerms(false);
    }
  }, [doc.id, toast]);

  useEffect(() => {
    if (open) {
      setSearchQuery('');
      setSuggestions([]);
      setTransferTarget(null);
      setCopied(false);
      void loadPermissions();
    }
  }, [open, loadPermissions]);

  // Debounced user search
  useEffect(() => {
    if (!open || !userCanInvite) return;
    const q = searchQuery.trim();
    if (q.length < 2) {
      setSuggestions([]);
      return;
    }
    const timer = window.setTimeout(async () => {
      setSearching(true);
      try {
        const res = await api.searchUsers(q);
        const existingIds = new Set(permissions.map((p) => p.userId));
        setSuggestions(res.users.filter((u) => !existingIds.has(u.id)));
      } catch {
        setSuggestions([]);
      } finally {
        setSearching(false);
      }
    }, 200);
    return () => window.clearTimeout(timer);
  }, [searchQuery, open, userCanInvite, permissions]);

  const handleInvite = async (identifier: string) => {
    const trimmed = identifier.trim();
    if (!trimmed) return;
    setInviting(true);
    try {
      await api.invitePermission(doc.id, {
        emailOrUsername: trimmed,
        role: selectedRole,
      });
      toast({
        tone: 'success',
        title: 'Collaborator invited',
        description: `${trimmed} added as ${ROLE_LABELS[selectedRole]}.`,
      });
      setSearchQuery('');
      setSuggestions([]);
      await loadPermissions();
    } catch (err) {
      toast({
        tone: 'danger',
        title: 'Invite failed',
        description: err instanceof Error ? err.message : 'Check the email or username.',
      });
    } finally {
      setInviting(false);
    }
  };

  const handleInviteSubmit = (e: FormEvent) => {
    e.preventDefault();
    void handleInvite(searchQuery);
  };

  const handleRoleChange = async (userId: string, nextRole: InviteRole) => {
    try {
      await api.updatePermission(doc.id, userId, { role: nextRole });
      setPermissions((prev) =>
        prev.map((p) => (p.userId === userId ? { ...p, role: nextRole } : p)),
      );
      toast({ tone: 'success', title: `Role updated to ${ROLE_LABELS[nextRole]}` });
    } catch (err) {
      toast({
        tone: 'danger',
        title: 'Failed to update role',
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const handleRemove = async (perm: DocumentPermission) => {
    try {
      await api.removePermission(doc.id, perm.userId);
      setPermissions((prev) => prev.filter((p) => p.userId !== perm.userId));
      toast({ tone: 'info', title: `Removed ${perm.user.displayName}` });
    } catch (err) {
      toast({
        tone: 'danger',
        title: 'Failed to remove collaborator',
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const handleTransferOwnership = async () => {
    if (!transferTarget) return;
    setTransferring(true);
    try {
      await api.transferOwnership(doc.id, { targetUserId: transferTarget.id });
      toast({
        tone: 'success',
        title: 'Ownership transferred',
        description: `${transferTarget.displayName} is now the owner.`,
      });
      setTransferTarget(null);
      await loadPermissions();
      onOwnershipTransferred?.();
    } catch (err) {
      toast({
        tone: 'danger',
        title: 'Transfer failed',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setTransferring(false);
    }
  };

  const handleShareModeChange = async (
    nextMode: ShareMode,
    options: {
      regenerate?: boolean;
      expiresInHours?: number | null;
      password?: string | null;
      successMessage?: string;
    } = {},
  ) => {
    if (!userIsOwner) return;
    setUpdatingLink(true);
    try {
      const res = await api.updateShareLink(doc.id, {
        shareMode: nextMode,
        regenerate: options.regenerate,
        ...(options.expiresInHours !== undefined ? { expiresInHours: options.expiresInHours } : {}),
        ...(options.password !== undefined ? { password: options.password } : {}),
      });
      setShareMode(res.document.shareMode);
      setShareToken(res.document.shareToken);
      setShareExpiresAt(res.document.shareExpiresAt ?? null);
      setShareHasPassword(Boolean(res.document.shareHasPassword));
      if (options.password !== undefined) {
        setPasswordDraft('');
      }
      onDocumentUpdated?.(res.document);
      toast({
        tone: 'success',
        title:
          options.successMessage ??
          (options.regenerate
            ? 'Share link regenerated'
            : nextMode === 'off'
              ? 'Public link disabled'
              : `Anyone with link can ${nextMode === 'editor' ? 'edit' : 'view'}`),
      });
    } catch (err) {
      toast({
        tone: 'danger',
        title: 'Could not update share link',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setUpdatingLink(false);
    }
  };

  const shareUrl =
    shareToken && shareMode !== 'off'
      ? `${window.location.origin}/share/${shareToken}`
      : '';

  const handleCopyLink = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      toast({ tone: 'success', title: 'Share link copied to clipboard' });
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast({ tone: 'warning', title: 'Copy failed', description: 'Select and copy the URL manually.' });
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Share "${doc.title}"`}
      description="Invite teammates by email or username, or manage link access."
      size="lg"
      footer={
        <Button variant="primary" size="sm" onClick={onClose}>
          Done
        </Button>
      }
    >
      <div className="flex flex-col gap-6">
        {/* Invite section */}
        {userCanInvite && (
          <form onSubmit={handleInviteSubmit} className="flex flex-col gap-2">
            <label htmlFor="invite-search" className="text-[13px] font-medium text-ink">
              Add collaborators
            </label>
            <div className="relative flex flex-col gap-2 sm:flex-row">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-ink-tertiary" />
                <input
                  id="invite-search"
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search name, @username, or email..."
                  className="h-9 w-full rounded-sm border border-border bg-surface pl-9 pr-3 text-[13px] text-ink placeholder:text-ink-tertiary transition-colors hover:border-border-strong focus:border-brand focus:outline-2 focus:outline-offset-0 focus:outline-brand/20"
                />
                {(suggestions.length > 0 || searching) && searchQuery.trim().length >= 2 && (
                  <div className="absolute left-0 right-0 top-full z-20 mt-1 max-h-52 overflow-y-auto rounded-md border border-border bg-surface p-1 shadow-md">
                    {searching && suggestions.length === 0 ? (
                      <p className="px-3 py-2 text-[12px] text-ink-secondary">Searching users…</p>
                    ) : (
                      suggestions.map((user) => (
                        <button
                          key={user.id}
                          type="button"
                          onClick={() => void handleInvite(user.username)}
                          className="flex w-full cursor-pointer items-center gap-2.5 rounded-sm px-2.5 py-2 text-left transition-colors hover:bg-muted"
                        >
                          <Avatar name={user.displayName} color={user.avatarColor} size="sm" />
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-[13px] font-medium text-ink">
                              {user.displayName}
                            </p>
                            <p className="truncate text-[12px] text-ink-secondary">
                              @{user.username} · {user.email}
                            </p>
                          </div>
                          <span className="text-[12px] font-medium text-brand">Invite</span>
                        </button>
                      ))
                    )}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2">
                <select
                  aria-label="Collaborator role"
                  value={selectedRole}
                  onChange={(e) => setSelectedRole(e.target.value as InviteRole)}
                  className="h-9 cursor-pointer rounded-sm border border-border bg-surface px-2.5 text-[13px] text-ink focus:border-brand focus:outline-2 focus:outline-offset-0 focus:outline-brand/20"
                >
                  <option value="editor">Editor</option>
                  <option value="commenter">Commenter</option>
                  <option value="viewer">Viewer</option>
                </select>
                <Button
                  type="submit"
                  variant="primary"
                  size="md"
                  loading={inviting}
                  disabled={!searchQuery.trim()}
                  leftIcon={<UserPlus className="h-4 w-4" />}
                >
                  Invite
                </Button>
              </div>
            </div>
          </form>
        )}

        {/* People with access */}
        <div className="flex flex-col gap-2 border-t border-border pt-5">
          <div className="flex items-center justify-between">
            <h3 className="font-sans text-[13px] font-semibold text-ink">People with access</h3>
            <span className="font-mono text-[11px] tabular-nums text-ink-tertiary">
              {permissions.length} {permissions.length === 1 ? 'person' : 'people'}
            </span>
          </div>

          {loadingPerms ? (
            <p className="py-4 text-[13px] text-ink-secondary">Loading collaborators…</p>
          ) : (
            <ul className="divide-y divide-border">
              {permissions.map((perm) => {
                const isRowOwner = perm.role === 'owner';
                const isSelf = perm.userId === currentUserId;
                return (
                  <li key={perm.id} className="flex items-center justify-between gap-3 py-2.5">
                    <div className="flex min-w-0 items-center gap-3">
                      <Avatar
                        name={perm.user.displayName}
                        color={perm.user.avatarColor}
                        size="md"
                      />
                      <div className="min-w-0">
                        <p className="truncate text-[14px] font-medium text-ink">
                          {perm.user.displayName}
                          {isSelf && (
                            <span className="ml-1.5 text-[12px] font-normal text-ink-tertiary">
                              (you)
                            </span>
                          )}
                        </p>
                        <p className="truncate text-[12px] text-ink-secondary">{perm.user.email}</p>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      {isRowOwner ? (
                        <Badge variant="brand">Owner</Badge>
                      ) : userIsOwner ? (
                        <>
                          <select
                            aria-label={`Role for ${perm.user.displayName}`}
                            value={perm.role}
                            onChange={(e) =>
                              void handleRoleChange(perm.userId, e.target.value as InviteRole)
                            }
                            className="h-8 cursor-pointer rounded-sm border border-border bg-surface px-2 text-[12px] font-medium text-ink hover:border-border-strong focus:border-brand focus:outline-2 focus:outline-offset-0 focus:outline-brand/20"
                          >
                            <option value="editor">Editor</option>
                            <option value="commenter">Commenter</option>
                            <option value="viewer">Viewer</option>
                          </select>
                          <Button
                            variant="ghost"
                            size="icon"
                            title="Transfer ownership"
                            aria-label={`Transfer ownership to ${perm.user.displayName}`}
                            onClick={() => setTransferTarget(perm.user)}
                          >
                            <ArrowRightLeft className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            title="Remove access"
                            aria-label={`Remove ${perm.user.displayName}`}
                            className="text-ink-secondary hover:bg-danger-soft hover:text-danger"
                            onClick={() => void handleRemove(perm)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </>
                      ) : (
                        <Badge variant="neutral">{ROLE_LABELS[perm.role]}</Badge>
                      )}
                    </div>
                  </li>
                );
              })}

              {permissions.length === 0 && owner && (
                <li className="flex items-center justify-between gap-3 py-2.5">
                  <div className="flex min-w-0 items-center gap-3">
                    <Avatar name={owner.displayName} color={owner.avatarColor} size="md" />
                    <div className="min-w-0">
                      <p className="truncate text-[14px] font-medium text-ink">
                        {owner.displayName}
                      </p>
                      <p className="truncate text-[12px] text-ink-secondary">{owner.email}</p>
                    </div>
                  </div>
                  <Badge variant="brand">Owner</Badge>
                </li>
              )}
            </ul>
          )}

          {/* Inline transfer ownership confirmation */}
          {transferTarget && (
            <div className="mt-2 flex flex-wrap items-center justify-between gap-3 rounded-md bg-warning-soft px-3.5 py-3">
              <p className="text-[13px] text-ink">
                Transfer ownership to{' '}
                <strong className="font-semibold">{transferTarget.displayName}</strong>? You will
                become an Editor.
              </p>
              <div className="flex items-center gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setTransferTarget(null)}
                  disabled={transferring}
                >
                  Cancel
                </Button>
                <Button
                  variant="danger"
                  size="sm"
                  loading={transferring}
                  onClick={() => void handleTransferOwnership()}
                >
                  Confirm transfer
                </Button>
              </div>
            </div>
          )}
        </div>

        {/* Share Link section */}
        <div className="flex flex-col gap-3 border-t border-border pt-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-sans text-[13px] font-semibold text-ink">General link access</h3>
              <p className="text-[12px] text-ink-secondary">
                {shareMode === 'off'
                  ? 'Only invited people can open this file.'
                  : shareMode === 'viewer'
                    ? 'Anyone signed in with the link can view.'
                    : 'Anyone signed in with the link can edit.'}
              </p>
            </div>

            {userIsOwner ? (
              <div
                role="radiogroup"
                aria-label="Share link mode"
                className="inline-flex rounded-md bg-muted p-0.5"
              >
                {SHARE_MODES.map((mode) => {
                  const Icon = mode.icon;
                  const active = shareMode === mode.value;
                  return (
                    <button
                      key={mode.value}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      disabled={updatingLink}
                      onClick={() => void handleShareModeChange(mode.value)}
                      className={cn(
                        'inline-flex cursor-pointer items-center gap-1.5 rounded-sm px-2.5 py-1.5 text-[12px] font-medium transition-colors',
                        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand',
                        active
                          ? 'bg-surface text-ink shadow-sm'
                          : 'text-ink-secondary hover:text-ink',
                      )}
                    >
                      <Icon className="h-3.5 w-3.5" strokeWidth={1.75} />
                      <span>{mode.label}</span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <Badge variant={shareMode === 'off' ? 'neutral' : 'brand'}>
                {shareMode === 'off' ? 'Off' : shareMode === 'viewer' ? 'Link View' : 'Link Edit'}
              </Badge>
            )}
          </div>

          {shareMode !== 'off' && shareUrl && (
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <input
                type="text"
                readOnly
                value={shareUrl}
                aria-label="Share link URL"
                onFocus={(e) => e.currentTarget.select()}
                className="h-9 flex-1 rounded-sm border border-border bg-canvas px-3 font-mono text-[12px] text-ink-secondary focus:border-brand focus:outline-none"
              />
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void handleCopyLink()}
                  leftIcon={copied ? <Check className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5" />}
                >
                  {copied ? 'Copied' : 'Copy link'}
                </Button>
                {userIsOwner && (
                  <Button
                    variant="ghost"
                    size="sm"
                    loading={updatingLink}
                    title="Regenerate link (invalidates previous URL)"
                    onClick={() => void handleShareModeChange(shareMode, { regenerate: true })}
                    leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
                  >
                    Regenerate
                  </Button>
                )}
              </div>
            </div>
          )}

          {shareMode !== 'off' && userIsOwner && (
            <div className="grid grid-cols-1 gap-3 border-t border-border/70 pt-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="share-expiration"
                  className="inline-flex items-center gap-1.5 text-[12px] font-medium text-ink"
                >
                  <Clock className="h-3.5 w-3.5 text-ink-tertiary" />
                  <span>Link expiration</span>
                </label>
                <select
                  id="share-expiration"
                  disabled={updatingLink}
                  value={shareExpiresAt ? 'custom' : 'never'}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === 'never') {
                      void handleShareModeChange(shareMode, {
                        expiresInHours: null,
                        successMessage: 'Link expiration removed',
                      });
                    } else if (val !== 'custom') {
                      const hrs = Number(val);
                      void handleShareModeChange(shareMode, {
                        expiresInHours: hrs,
                        successMessage: `Link will expire in ${hrs === 24 ? '24 hours' : `${hrs / 24} days`}`,
                      });
                    }
                  }}
                  className="h-9 cursor-pointer rounded-sm border border-border bg-surface px-2.5 text-[12.5px] text-ink focus:border-brand focus:outline-none"
                >
                  <option value="never">Never expires</option>
                  {shareExpiresAt && (
                    <option value="custom">
                      Expires {new Date(shareExpiresAt).toLocaleDateString()}
                    </option>
                  )}
                  <option value="24">24 hours</option>
                  <option value="168">7 days</option>
                  <option value="720">30 days</option>
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="share-password"
                  className="inline-flex items-center justify-between text-[12px] font-medium text-ink"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <KeyRound className="h-3.5 w-3.5 text-ink-tertiary" />
                    <span>Password protection</span>
                  </span>
                  {shareHasPassword && <Badge variant="warning">Protected</Badge>}
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    id="share-password"
                    type="password"
                    value={passwordDraft}
                    onChange={(e) => setPasswordDraft(e.target.value)}
                    placeholder={
                      shareHasPassword ? 'Enter new password…' : 'Set optional password…'
                    }
                    className="h-9 min-w-0 flex-1 rounded-sm border border-border bg-surface px-2.5 text-[12.5px] text-ink placeholder:text-ink-tertiary focus:border-brand focus:outline-none"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={updatingLink || passwordDraft.trim().length < 4}
                    onClick={() =>
                      void handleShareModeChange(shareMode, {
                        password: passwordDraft.trim(),
                        successMessage: 'Share link password updated',
                      })
                    }
                  >
                    Set
                  </Button>
                  {shareHasPassword && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={updatingLink}
                      onClick={() =>
                        void handleShareModeChange(shareMode, {
                          password: null,
                          successMessage: 'Share link password removed',
                        })
                      }
                    >
                      Clear
                    </Button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
