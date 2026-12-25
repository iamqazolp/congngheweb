import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Check, Loader2, LogOut, Search, Trash2, UserPlus } from 'lucide-react';
import {
  AVATAR_COLORS,
  type Organization,
  type OrganizationMember,
  type OrgRole,
  type UserSummary,
} from '@collabstudio/shared';
import { api } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { cn } from '@/lib/utils';

export interface CreateOrganizationModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: (org: Organization) => void;
}

export function CreateOrganizationModal({
  open,
  onClose,
  onCreated,
}: CreateOrganizationModalProps) {
  const { toast } = useToast();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [color, setColor] = useState<string>(AVATAR_COLORS[0]);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setName('');
      setDescription('');
      setColor(AVATAR_COLORS[0]);
      setError(null);
    }
  }, [open]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (name.trim().length < 2) {
      setError('Team name must be at least 2 characters.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.createOrganization({
        name: name.trim(),
        description: description.trim() || undefined,
        avatarColor: color,
      });
      toast({ tone: 'success', title: `Created team "${res.organization.name}"` });
      onCreated(res.organization);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create team.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Create a team"
      description="Share documents, slide decks, whiteboards, and folders with everyone in your team."
      size="md"
    >
      {error && (
        <div
          role="alert"
          className="mb-4 rounded-sm bg-danger-soft px-3 py-2 text-[13px] font-medium text-danger"
        >
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
        <Input
          label="Team name"
          placeholder="Product Design or Engineering"
          value={name}
          onChange={(e) => setName(e.target.value)}
          autoFocus
        />
        <Input
          label="Description (optional)"
          placeholder="What does this team work on?"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />

        <div>
          <span className="mb-2 block text-[13px] font-medium text-ink">Team badge color</span>
          <div className="flex flex-wrap gap-2">
            {AVATAR_COLORS.map((swatch) => {
              const active = color === swatch;
              return (
                <button
                  key={swatch}
                  type="button"
                  aria-label={`Color ${swatch}`}
                  onClick={() => setColor(swatch)}
                  className={cn(
                    'flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border transition-transform hover:scale-105',
                    active ? 'border-ink ring-2 ring-brand/40' : 'border-transparent',
                  )}
                  style={{ backgroundColor: swatch }}
                >
                  {active && <Check className="h-3.5 w-3.5 text-white" strokeWidth={2.5} />}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-border pt-4">
          <Button type="button" variant="secondary" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" size="sm" loading={submitting}>
            Create team
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export interface OrganizationSettingsModalProps {
  open: boolean;
  org: Organization | null;
  onClose: () => void;
  onUpdated: (org: Organization) => void;
  onDeletedOrLeft: (orgId: string) => void;
}

export function OrganizationSettingsModal({
  open,
  org,
  onClose,
  onUpdated,
  onDeletedOrLeft,
}: OrganizationSettingsModalProps) {
  const { user } = useAuth();
  const { toast } = useToast();

  const [members, setMembers] = useState<OrganizationMember[]>([]);
  const [myRole, setMyRole] = useState<OrgRole>('member');
  const [loading, setLoading] = useState(false);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);

  const [inviteQuery, setInviteQuery] = useState('');
  const [inviteRole, setInviteRole] = useState<'admin' | 'member'>('member');
  const [searchResults, setSearchResults] = useState<UserSummary[]>([]);
  const [inviting, setInviting] = useState(false);

  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const canManage = myRole === 'owner' || myRole === 'admin';
  const isOwner = myRole === 'owner';

  const loadDetail = useCallback(async () => {
    if (!org) return;
    setLoading(true);
    try {
      const res = await api.getOrganization(org.id);
      setMembers(res.members);
      setMyRole(res.role);
      setName(res.organization.name);
      setDescription(res.organization.description ?? '');
    } catch (err) {
      toast({
        tone: 'danger',
        title: 'Could not load team details',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setLoading(false);
    }
  }, [org, toast]);

  useEffect(() => {
    if (open && org) {
      setConfirmDelete(false);
      setInviteQuery('');
      setSearchResults([]);
      void loadDetail();
    }
  }, [open, org, loadDetail]);

  useEffect(() => {
    if (!open || !canManage || inviteQuery.trim().length < 2) {
      setSearchResults([]);
      return;
    }
    const timer = window.setTimeout(async () => {
      try {
        const res = await api.searchUsers(inviteQuery.trim());
        const existingIds = new Set(members.map((m) => m.userId));
        setSearchResults(res.users.filter((u) => !existingIds.has(u.id)));
      } catch {
        setSearchResults([]);
      }
    }, 200);
    return () => window.clearTimeout(timer);
  }, [open, canManage, inviteQuery, members]);

  if (!org) return null;

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    if (!canManage || name.trim().length < 2) return;
    setSavingSettings(true);
    try {
      const res = await api.updateOrganization(org.id, {
        name: name.trim(),
        description: description.trim(),
      });
      onUpdated(res.organization);
      toast({ tone: 'success', title: 'Team settings updated' });
    } catch (err) {
      toast({
        tone: 'danger',
        title: 'Could not update team',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSavingSettings(false);
    }
  };

  const handleInvite = async (emailOrUsername: string) => {
    if (!emailOrUsername.trim()) return;
    setInviting(true);
    try {
      const res = await api.inviteOrgMember(org.id, {
        emailOrUsername: emailOrUsername.trim(),
        role: inviteRole,
      });
      setMembers((prev) => {
        const idx = prev.findIndex((m) => m.userId === res.member.userId);
        if (idx >= 0) {
          const next = prev.slice();
          next[idx] = res.member;
          return next;
        }
        return [...prev, res.member];
      });
      setInviteQuery('');
      setSearchResults([]);
      toast({ tone: 'success', title: `Added ${res.member.user.displayName} to team` });
    } catch (err) {
      toast({
        tone: 'danger',
        title: 'Could not invite member',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setInviting(false);
    }
  };

  const handleRoleChange = async (userId: string, nextRole: 'admin' | 'member') => {
    try {
      const res = await api.updateOrgMember(org.id, userId, { role: nextRole });
      setMembers((prev) => prev.map((m) => (m.userId === userId ? res.member : m)));
      toast({ tone: 'success', title: 'Member role updated' });
    } catch (err) {
      toast({
        tone: 'danger',
        title: 'Could not update role',
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const handleRemoveMember = async (member: OrganizationMember) => {
    try {
      await api.removeOrgMember(org.id, member.userId);
      if (member.userId === user?.id) {
        toast({ tone: 'info', title: `Left "${org.name}"` });
        onDeletedOrLeft(org.id);
        onClose();
      } else {
        setMembers((prev) => prev.filter((m) => m.userId !== member.userId));
        toast({ tone: 'info', title: `Removed ${member.user.displayName}` });
      }
    } catch (err) {
      toast({
        tone: 'danger',
        title: 'Action failed',
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const handleDeleteOrg = async () => {
    setDeleting(true);
    try {
      await api.deleteOrganization(org.id);
      toast({
        tone: 'info',
        title: `Deleted "${org.name}"`,
        description: 'Team documents were moved to their owners’ personal workspaces.',
      });
      onDeletedOrLeft(org.id);
      onClose();
    } catch (err) {
      toast({
        tone: 'danger',
        title: 'Could not delete team',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={org.name}
      description="Manage team profile, members, and shared workspace access."
      size="lg"
    >
      {loading ? (
        <div className="flex items-center justify-center py-10 text-ink-secondary">
          <Loader2 className="h-5 w-5 animate-spin text-brand" />
        </div>
      ) : (
        <div className="flex flex-col gap-5">
          {/* Team settings (owner / admin) */}
          {canManage && (
            <form onSubmit={handleSaveSettings} className="flex flex-col gap-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Input
                  label="Team name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
                <Input
                  label="Description"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Optional team description"
                />
              </div>
              <div className="flex justify-end">
                <Button type="submit" variant="secondary" size="sm" loading={savingSettings}>
                  Save team details
                </Button>
              </div>
            </form>
          )}

          {/* Invite members */}
          {canManage && (
            <div className="border-t border-border pt-4">
              <p className="mb-2 text-[13px] font-semibold text-ink">Invite team member</p>
              <div className="flex flex-col gap-2 sm:flex-row">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-tertiary" />
                  <input
                    value={inviteQuery}
                    onChange={(e) => setInviteQuery(e.target.value)}
                    placeholder="Search by email or username…"
                    className="h-9 w-full rounded-sm border border-border bg-surface pl-9 pr-3 text-[13px] text-ink outline-none focus:border-brand"
                  />
                </div>
                <select
                  aria-label="Member role"
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value as 'admin' | 'member')}
                  className="h-9 rounded-sm border border-border bg-surface px-2.5 text-[13px] text-ink outline-none focus:border-brand"
                >
                  <option value="member">Member</option>
                  <option value="admin">Admin</option>
                </select>
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  loading={inviting}
                  disabled={!inviteQuery.trim()}
                  onClick={() => handleInvite(inviteQuery)}
                >
                  <UserPlus className="h-3.5 w-3.5" strokeWidth={1.75} />
                  <span>Invite</span>
                </Button>
              </div>

              {searchResults.length > 0 && (
                <ul className="mt-2 divide-y divide-border rounded-md border border-border bg-canvas">
                  {searchResults.slice(0, 4).map((u) => (
                    <li
                      key={u.id}
                      className="flex items-center justify-between px-3 py-2 text-[13px]"
                    >
                      <div className="flex items-center gap-2.5">
                        <Avatar name={u.displayName} color={u.avatarColor} size="xs" />
                        <div>
                          <p className="font-medium text-ink">{u.displayName}</p>
                          <p className="text-[12px] text-ink-tertiary">{u.email}</p>
                        </div>
                      </div>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => handleInvite(u.username)}
                      >
                        Add
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {/* Member list */}
          <div className="border-t border-border pt-4">
            <div className="mb-2 flex items-center justify-between">
              <p className="text-[13px] font-semibold text-ink">
                Members ({members.length})
              </p>
              <span className="text-[12px] text-ink-tertiary">
                All members can edit team documents
              </span>
            </div>
            <ul className="divide-y divide-border">
              {members.map((m) => {
                const isSelf = m.userId === user?.id;
                return (
                  <li key={m.id} className="flex items-center justify-between gap-3 py-2.5">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <Avatar name={m.user.displayName} color={m.user.avatarColor} size="sm" />
                      <div className="min-w-0">
                        <p className="truncate text-[13px] font-medium text-ink">
                          {m.user.displayName}
                          {isSelf && <span className="ml-1.5 text-ink-tertiary">(you)</span>}
                        </p>
                        <p className="truncate text-[12px] text-ink-tertiary">
                          @{m.user.username} · {m.user.email}
                        </p>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      {m.role === 'owner' ? (
                        <Badge variant="brand">Owner</Badge>
                      ) : canManage ? (
                        <>
                          <select
                            aria-label={`Role for ${m.user.displayName}`}
                            value={m.role}
                            onChange={(e) =>
                              handleRoleChange(m.userId, e.target.value as 'admin' | 'member')
                            }
                            className="h-8 rounded-sm border border-border bg-surface px-2 text-[12px] text-ink outline-none focus:border-brand"
                          >
                            <option value="admin">Admin</option>
                            <option value="member">Member</option>
                          </select>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            aria-label={`Remove ${m.user.displayName}`}
                            onClick={() => handleRemoveMember(m)}
                            className="text-ink-tertiary hover:text-danger"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </>
                      ) : (
                        <>
                          <Badge variant="neutral">{m.role === 'admin' ? 'Admin' : 'Member'}</Badge>
                          {isSelf && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => handleRemoveMember(m)}
                              className="text-danger"
                            >
                              <LogOut className="h-3.5 w-3.5" />
                              <span>Leave</span>
                            </Button>
                          )}
                        </>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>

          {/* Danger zone / Footer */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
            {isOwner ? (
              confirmDelete ? (
                <div className="flex items-center gap-2">
                  <span className="text-[12px] font-medium text-danger">
                    Delete team? Docs move to personal workspaces.
                  </span>
                  <Button
                    type="button"
                    variant="danger"
                    size="sm"
                    loading={deleting}
                    onClick={handleDeleteOrg}
                  >
                    Confirm delete
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setConfirmDelete(false)}
                  >
                    Cancel
                  </Button>
                </div>
              ) : (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setConfirmDelete(true)}
                  className="text-danger hover:bg-danger-soft"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Delete team</span>
                </Button>
              )
            ) : (
              <div />
            )}

            <Button type="button" variant="primary" size="sm" onClick={onClose}>
              Done
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
