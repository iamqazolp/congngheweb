import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  ArrowLeft,
  Ban,
  CheckCircle2,
  Database,
  FileText,
  FolderKanban,
  HardDrive,
  LogOut,
  Mail,
  MailCheck,
  RefreshCw,
  Search,
  Shield,
  ShieldCheck,
  ShieldOff,
  Trash2,
  Users,
} from 'lucide-react';
import type { AdminOverviewResponse, AdminUserRecord } from '@collabstudio/shared';
import { api } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';
import { ConfirmModal } from '@/components/studio/ConfirmModal';
import { cn, formatRelativeTime } from '@/lib/utils';

type AdminTab = 'overview' | 'users' | 'content' | 'audit';
type UserFilter = 'all' | 'admin' | 'guest' | 'unverified' | 'suspended';

const TABS: Array<{ id: AdminTab; label: string; icon: typeof ShieldCheck }> = [
  { id: 'overview', label: 'Overview', icon: ShieldCheck },
  { id: 'users', label: 'Users', icon: Users },
  { id: 'content', label: 'Documents & Teams', icon: FolderKanban },
  { id: 'audit', label: 'Audit Logs', icon: Activity },
];

const USER_FILTERS: Array<{ id: UserFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'admin', label: 'Admins' },
  { id: 'guest', label: 'Guests' },
  { id: 'unverified', label: 'Unverified' },
  { id: 'suspended', label: 'Suspended' },
];

export function AdminPage() {
  const { user: currentUser } = useAuth();
  const { toast } = useToast();
  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [overview, setOverview] = useState<AdminOverviewResponse | null>(null);
  const [loadingOverview, setLoadingOverview] = useState(true);

  // Users management state
  const [users, setUsers] = useState<AdminUserRecord[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [userQuery, setUserQuery] = useState('');
  const [userFilter, setUserFilter] = useState<UserFilter>('all');
  const [busyUserId, setBusyUserId] = useState<string | null>(null);
  const [userToDelete, setUserToDelete] = useState<AdminUserRecord | null>(null);
  const [deletingUser, setDeletingUser] = useState(false);

  const loadOverview = useCallback(async () => {
    setLoadingOverview(true);
    try {
      const data = await api.adminOverview();
      setOverview(data);
    } catch (err) {
      toast({
        tone: 'danger',
        title: 'Could not load system overview',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setLoadingOverview(false);
    }
  }, [toast]);

  const loadUsers = useCallback(async () => {
    setLoadingUsers(true);
    try {
      const res = await api.adminListUsers({ q: userQuery.trim(), filter: userFilter });
      setUsers(res.users ?? []);
    } catch (err) {
      toast({
        tone: 'danger',
        title: 'Could not load users',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setLoadingUsers(false);
    }
  }, [userQuery, userFilter, toast]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    if (activeTab !== 'users') return;
    const timer = window.setTimeout(() => void loadUsers(), 160);
    return () => window.clearTimeout(timer);
  }, [activeTab, loadUsers]);

  const handleUpdateUser = async (
    target: AdminUserRecord,
    patch: { systemRole?: 'admin' | 'user'; isSuspended?: boolean; emailVerified?: boolean },
    successMsg: string,
  ) => {
    setBusyUserId(target.id);
    try {
      await api.adminUpdateUser(target.id, patch);
      toast({ tone: 'success', title: successMsg });
      await Promise.all([loadUsers(), loadOverview()]);
    } catch (err) {
      toast({
        tone: 'danger',
        title: 'Update failed',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setBusyUserId(null);
    }
  };

  const handleRevokeSessions = async (target: AdminUserRecord) => {
    setBusyUserId(target.id);
    try {
      const res = await api.adminRevokeUserSessions(target.id);
      toast({
        tone: 'success',
        title: `Revoked ${res.revokedCount} session${res.revokedCount === 1 ? '' : 's'} for @${target.username}`,
      });
      await Promise.all([loadUsers(), loadOverview()]);
    } catch (err) {
      toast({
        tone: 'danger',
        title: 'Could not revoke sessions',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setBusyUserId(null);
    }
  };

  const handleConfirmDeleteUser = async () => {
    if (!userToDelete) return;
    setDeletingUser(true);
    try {
      await api.adminDeleteUser(userToDelete.id);
      toast({ tone: 'info', title: `Deleted @${userToDelete.username}` });
      setUserToDelete(null);
      await Promise.all([loadUsers(), loadOverview()]);
    } catch (err) {
      toast({
        tone: 'danger',
        title: 'Delete failed',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setDeletingUser(false);
    }
  };

  const handleRefreshAll = () => {
    void loadOverview();
    if (activeTab === 'users') void loadUsers();
  };

  const stats = overview?.stats;
  const services = overview?.services;

  return (
    <div className="min-h-screen bg-canvas text-ink">
      <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b border-border bg-surface px-4 sm:px-6">
        <div className="flex items-center gap-3">
          <Link to="/">
            <Button variant="ghost" size="sm" leftIcon={<ArrowLeft className="h-4 w-4" />}>
              Workspace
            </Button>
          </Link>
          <span className="h-4 w-px bg-border" aria-hidden="true" />
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-brand" strokeWidth={2} />
            <span className="font-display text-[16px] font-semibold text-ink">System Admin</span>
          </div>
        </div>
        <Button
          variant="outline"
          size="sm"
          loading={loadingOverview || loadingUsers}
          leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
          onClick={handleRefreshAll}
        >
          Refresh
        </Button>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-[28px] font-bold leading-tight tracking-[-0.02em] text-ink">
              Administration Console
            </h1>
            <p className="mt-1 text-[14px] text-ink-secondary">
              Monitor workspace health, manage user accounts, moderate shared files, and review audit logs.
            </p>
          </div>
        </div>

        {/* Navigation Tabs */}
        <nav
          aria-label="Admin sections"
          className="mt-6 flex items-center gap-1 overflow-x-auto border-b border-border"
        >
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  'inline-flex shrink-0 cursor-pointer items-center gap-2 border-b-2 px-4 py-2.5 text-[13.5px] font-medium transition-colors',
                  active
                    ? 'border-brand text-brand'
                    : 'border-transparent text-ink-secondary hover:text-ink',
                )}
              >
                <Icon className="h-4 w-4" strokeWidth={1.75} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Overview Tab */}
        {activeTab === 'overview' && (
          <div className="mt-6 space-y-6">
            <section
              aria-label="System KPIs"
              className="grid grid-cols-2 divide-y divide-border rounded-lg border border-border bg-surface sm:grid-cols-4 sm:divide-x sm:divide-y-0"
            >
              {[
                {
                  label: 'Total Users',
                  value: stats?.usersTotal ?? 0,
                  sub: `${stats?.usersRegistered ?? 0} registered · ${stats?.usersGuests ?? 0} guest`,
                },
                {
                  label: 'Active Documents',
                  value: stats?.documentsTotal ?? 0,
                  sub: `${stats?.documentsDoc ?? 0} doc · ${stats?.documentsPptx ?? 0} pptx · ${stats?.documentsWhiteboard ?? 0} board`,
                },
                {
                  label: 'Teams / Orgs',
                  value: stats?.orgsTotal ?? 0,
                  sub: `${stats?.documentsSharedPublic ?? 0} public share links`,
                },
                {
                  label: 'Active Sessions',
                  value: stats?.activeSessions ?? 0,
                  sub: `${stats?.commentsTotal ?? 0} comments · ${stats?.snapshotsTotal ?? 0} snapshots`,
                },
              ].map((kpi) => (
                <div key={kpi.label} className="px-5 py-4">
                  <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.04em] text-ink-tertiary">
                    {kpi.label}
                  </p>
                  <p className="mt-1.5 font-display text-[28px] font-bold leading-none tabular-nums text-ink">
                    {kpi.value}
                  </p>
                  <p className="mt-2 text-[12px] text-ink-secondary">{kpi.sub}</p>
                </div>
              ))}
            </section>

            {/* User Health Breakdown + Service Health */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <section className="rounded-lg border border-border bg-surface p-6">
                <div className="flex items-center gap-2">
                  <Users className="h-4 w-4 text-ink-secondary" />
                  <h2 className="font-display text-[17px] font-semibold text-ink">
                    Account Directory Breakdown
                  </h2>
                </div>
                <dl className="mt-4 divide-y divide-border text-[13.5px]">
                  {[
                    { label: 'Administrators', value: stats?.usersAdmins ?? 0, tone: 'brand' as const },
                    { label: 'Verified Emails', value: stats?.usersVerified ?? 0, tone: 'success' as const },
                    { label: 'Guest Sessions', value: stats?.usersGuests ?? 0, tone: 'warning' as const },
                    { label: 'Suspended Accounts', value: stats?.usersSuspended ?? 0, tone: 'danger' as const },
                    { label: 'Files in Trash', value: stats?.documentsTrashed ?? 0, tone: 'neutral' as const },
                  ].map((row) => (
                    <div key={row.label} className="flex items-center justify-between py-2.5">
                      <dt className="text-ink-secondary">{row.label}</dt>
                      <dd>
                        <Badge variant={row.tone}>{row.value}</Badge>
                      </dd>
                    </div>
                  ))}
                </dl>
              </section>

              <section className="rounded-lg border border-border bg-surface p-6">
                <div className="flex items-center gap-2">
                  <Database className="h-4 w-4 text-ink-secondary" />
                  <h2 className="font-display text-[17px] font-semibold text-ink">
                    Edge Infrastructure & Integrations
                  </h2>
                </div>
                <ul className="mt-4 divide-y divide-border text-[13.5px]">
                  <li className="flex items-center justify-between py-2.5">
                    <span className="inline-flex items-center gap-2 text-ink-secondary">
                      <Database className="h-3.5 w-3.5 text-ink-tertiary" />
                      Cloudflare D1 Database
                    </span>
                    <Badge variant={services?.database === 'ok' ? 'success' : 'danger'}>
                      <CheckCircle2 className="mr-1 h-3 w-3" />
                      {services?.database === 'ok' ? 'Operational' : 'Error'}
                    </Badge>
                  </li>
                  <li className="flex items-center justify-between py-2.5">
                    <span className="inline-flex items-center gap-2 text-ink-secondary">
                      <FileText className="h-3.5 w-3.5 text-ink-tertiary" />
                      CollabRoom Durable Objects (SQLite)
                    </span>
                    <Badge variant="success">Operational</Badge>
                  </li>
                  <li className="flex items-center justify-between py-2.5">
                    <span className="inline-flex items-center gap-2 text-ink-secondary">
                      <HardDrive className="h-3.5 w-3.5 text-ink-tertiary" />
                      Media Storage (Cloudflare R2)
                    </span>
                    <Badge variant={services?.r2MediaBound ? 'success' : 'neutral'}>
                      {services?.r2MediaBound ? 'R2 Bound' : 'Inline Fallback ($0)'}
                    </Badge>
                  </li>
                  <li className="flex items-center justify-between py-2.5">
                    <span className="inline-flex items-center gap-2 text-ink-secondary">
                      <ShieldCheck className="h-3.5 w-3.5 text-ink-tertiary" />
                      Google OAuth 2.0
                    </span>
                    <Badge variant={services?.googleOAuthConfigured ? 'success' : 'neutral'}>
                      {services?.googleOAuthConfigured ? 'Configured' : 'Not Configured'}
                    </Badge>
                  </li>
                  <li className="flex items-center justify-between py-2.5">
                    <span className="inline-flex items-center gap-2 text-ink-secondary">
                      <Mail className="h-3.5 w-3.5 text-ink-tertiary" />
                      Transactional Email (Resend)
                    </span>
                    <Badge variant={services?.mailerConfigured ? 'success' : 'warning'}>
                      {services?.mailerConfigured ? 'Live SMTP/API' : 'Local Dev Preview'}
                    </Badge>
                  </li>
                </ul>
              </section>
            </div>
          </div>
        )}

        {/* Users Tab */}
        {activeTab === 'users' && (
          <section className="mt-6 rounded-lg border border-border bg-surface">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4">
              <div className="relative w-full max-w-sm">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-ink-tertiary" />
                <input
                  type="search"
                  value={userQuery}
                  onChange={(e) => setUserQuery(e.target.value)}
                  placeholder="Search name, @username, or email…"
                  aria-label="Search users"
                  className="h-9 w-full rounded-sm border border-border bg-canvas pl-9 pr-3 text-[13px] text-ink placeholder:text-ink-tertiary focus:border-brand focus:bg-surface focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center gap-1">
                {USER_FILTERS.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setUserFilter(f.id)}
                    className={cn(
                      'cursor-pointer rounded-sm px-2.5 py-1.5 text-[12px] font-medium transition-colors',
                      userFilter === f.id
                        ? 'bg-brand-soft text-brand'
                        : 'text-ink-secondary hover:bg-muted hover:text-ink',
                    )}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            {loadingUsers ? (
              <p className="p-6 text-[13.5px] text-ink-secondary">Loading users…</p>
            ) : users.length === 0 ? (
              <p className="p-8 text-center text-[14px] text-ink-secondary">
                No users match the current filter.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-left text-[13px]">
                  <thead className="border-b border-border bg-canvas/60 font-mono text-[11px] uppercase tracking-[0.04em] text-ink-tertiary">
                    <tr>
                      <th className="px-4 py-2.5 font-semibold">User</th>
                      <th className="px-4 py-2.5 font-semibold">Status & Role</th>
                      <th className="px-4 py-2.5 font-semibold">Usage</th>
                      <th className="px-4 py-2.5 font-semibold">Joined</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {users.map((u) => {
                      const isSelf = u.id === currentUser?.id;
                      const busy = busyUserId === u.id;
                      return (
                        <tr key={u.id} className="hover:bg-canvas/40">
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-2.5">
                              <Avatar name={u.displayName} color={u.avatarColor} size="sm" />
                              <div className="min-w-0">
                                <p className="truncate font-medium text-ink">
                                  {u.displayName}
                                  {isSelf && (
                                    <span className="ml-1.5 text-[11px] font-normal text-ink-tertiary">
                                      (you)
                                    </span>
                                  )}
                                </p>
                                <p className="truncate text-[12px] text-ink-secondary">
                                  @{u.username} · {u.isGuest ? 'Guest' : u.email}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {u.systemRole === 'admin' && <Badge variant="brand">Admin</Badge>}
                              {u.isSuspended ? (
                                <Badge variant="danger">Suspended</Badge>
                              ) : u.isGuest ? (
                                <Badge variant="warning">Guest</Badge>
                              ) : u.emailVerified ? (
                                <Badge variant="success">Verified</Badge>
                              ) : (
                                <Badge variant="neutral">Unverified</Badge>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-3 font-mono text-[12px] tabular-nums text-ink-secondary">
                            {u.ownedDocumentsCount} docs · {u.activeSessionsCount} sess · {u.orgCount}{' '}
                            teams
                          </td>
                          <td className="px-4 py-3 font-mono text-[11.5px] tabular-nums text-ink-tertiary">
                            {formatRelativeTime(u.createdAt)}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="inline-flex items-center justify-end gap-1">
                              {!u.isGuest && !u.emailVerified && (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  disabled={busy}
                                  title="Mark email verified"
                                  onClick={() =>
                                    void handleUpdateUser(
                                      u,
                                      { emailVerified: true },
                                      `Verified email for @${u.username}`,
                                    )
                                  }
                                >
                                  <MailCheck className="h-3.5 w-3.5" />
                                </Button>
                              )}
                              {!isSelf && !u.isGuest && (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  disabled={busy}
                                  title={
                                    u.systemRole === 'admin'
                                      ? 'Revoke Admin role'
                                      : 'Promote to Admin'
                                  }
                                  onClick={() =>
                                    void handleUpdateUser(
                                      u,
                                      { systemRole: u.systemRole === 'admin' ? 'user' : 'admin' },
                                      u.systemRole === 'admin'
                                        ? `Removed admin role from @${u.username}`
                                        : `Promoted @${u.username} to Admin`,
                                    )
                                  }
                                >
                                  {u.systemRole === 'admin' ? (
                                    <ShieldOff className="h-3.5 w-3.5 text-warning" />
                                  ) : (
                                    <Shield className="h-3.5 w-3.5 text-brand" />
                                  )}
                                </Button>
                              )}
                              {u.activeSessionsCount > 0 && !isSelf && (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  disabled={busy}
                                  title="Revoke all sessions"
                                  onClick={() => void handleRevokeSessions(u)}
                                >
                                  <LogOut className="h-3.5 w-3.5" />
                                </Button>
                              )}
                              {!isSelf && (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  disabled={busy}
                                  title={u.isSuspended ? 'Unsuspend account' : 'Suspend account'}
                                  onClick={() =>
                                    void handleUpdateUser(
                                      u,
                                      { isSuspended: !u.isSuspended },
                                      u.isSuspended
                                        ? `Unsuspended @${u.username}`
                                        : `Suspended @${u.username}`,
                                    )
                                  }
                                  className={u.isSuspended ? 'text-success' : 'text-warning'}
                                >
                                  <Ban className="h-3.5 w-3.5" />
                                </Button>
                              )}
                              {!isSelf && (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  disabled={busy}
                                  title="Delete user permanently"
                                  aria-label={`Delete user ${u.username}`}
                                  onClick={() => setUserToDelete(u)}
                                  className="text-danger hover:bg-danger-soft hover:text-danger"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        {(activeTab === 'content' || activeTab === 'audit') && (
          <div className="mt-6 rounded-lg border border-border bg-surface p-8 text-center text-[14px] text-ink-secondary">
            Loading section…
          </div>
        )}
      </main>

      <ConfirmModal
        open={Boolean(userToDelete)}
        onClose={() => setUserToDelete(null)}
        onConfirm={handleConfirmDeleteUser}
        title="Delete user account?"
        description={`@${userToDelete?.username ?? ''} and all documents owned exclusively by this account will be permanently removed.`}
        confirmLabel="Delete user"
        danger
        loading={deletingUser}
      />
    </div>
  );
}
