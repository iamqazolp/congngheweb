import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  ArrowLeft,
  Ban,
  Building2,
  CheckCircle2,
  Database,
  ExternalLink,
  FileText,
  FolderKanban,
  HardDrive,
  Link2Off,
  Lock,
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
import type {
  AdminAuditLogRecord,
  AdminDocumentRecord,
  AdminOrgRecord,
  AdminOverviewResponse,
  AdminUserRecord,
} from '@collabstudio/shared';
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
type DocFilter = 'all' | 'doc' | 'pptx' | 'whiteboard' | 'shared';
type AuditFilter = 'all' | 'admin.' | 'auth.' | 'document.' | 'permission.' | 'org.';

const DOC_FILTERS: Array<{ id: DocFilter; label: string }> = [
  { id: 'all', label: 'All files' },
  { id: 'doc', label: 'Docs' },
  { id: 'pptx', label: 'Slides' },
  { id: 'whiteboard', label: 'Whiteboards' },
  { id: 'shared', label: 'Public Links' },
];

const AUDIT_FILTERS: Array<{ id: AuditFilter; label: string }> = [
  { id: 'all', label: 'All events' },
  { id: 'admin.', label: 'Admin' },
  { id: 'auth.', label: 'Auth' },
  { id: 'document.', label: 'Documents' },
  { id: 'permission.', label: 'Permissions' },
  { id: 'org.', label: 'Teams' },
];

function summarizeAuditMeta(meta: Record<string, unknown>): string {
  const entries = Object.entries(meta)
    .filter(([, v]) => v !== null && v !== undefined && v !== '')
    .slice(0, 4)
    .map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`);
  return entries.join(' · ');
}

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

  // Documents & Teams moderation state
  const [documents, setDocuments] = useState<AdminDocumentRecord[]>([]);
  const [orgs, setOrgs] = useState<AdminOrgRecord[]>([]);
  const [loadingContent, setLoadingContent] = useState(false);
  const [contentQuery, setContentQuery] = useState('');
  const [docFilter, setDocFilter] = useState<DocFilter>('all');
  const [busyContentId, setBusyContentId] = useState<string | null>(null);
  const [docToDelete, setDocToDelete] = useState<AdminDocumentRecord | null>(null);
  const [orgToDelete, setOrgToDelete] = useState<AdminOrgRecord | null>(null);
  const [deletingContent, setDeletingContent] = useState(false);

  // Global audit logs state
  const [auditLogs, setAuditLogs] = useState<AdminAuditLogRecord[]>([]);
  const [loadingAudit, setLoadingAudit] = useState(false);
  const [auditQuery, setAuditQuery] = useState('');
  const [auditFilter, setAuditFilter] = useState<AuditFilter>('all');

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

  const loadContent = useCallback(async () => {
    setLoadingContent(true);
    try {
      const q = contentQuery.trim();
      const [docsRes, orgsRes] = await Promise.all([
        api.adminListDocuments({
          q,
          type: docFilter === 'shared' ? 'all' : docFilter,
          shareOnly: docFilter === 'shared',
        }),
        api.adminListOrgs(q),
      ]);
      setDocuments(docsRes.documents ?? []);
      setOrgs(orgsRes.orgs ?? []);
    } catch (err) {
      toast({
        tone: 'danger',
        title: 'Could not load documents & teams',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setLoadingContent(false);
    }
  }, [contentQuery, docFilter, toast]);

  const loadAuditLogs = useCallback(async () => {
    setLoadingAudit(true);
    try {
      const res = await api.adminListAuditLogs({
        q: auditQuery.trim(),
        action: auditFilter,
      });
      setAuditLogs(res.logs ?? []);
    } catch (err) {
      toast({
        tone: 'danger',
        title: 'Could not load audit logs',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setLoadingAudit(false);
    }
  }, [auditQuery, auditFilter, toast]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    if (activeTab !== 'users') return;
    const timer = window.setTimeout(() => void loadUsers(), 160);
    return () => window.clearTimeout(timer);
  }, [activeTab, loadUsers]);

  useEffect(() => {
    if (activeTab !== 'content') return;
    const timer = window.setTimeout(() => void loadContent(), 160);
    return () => window.clearTimeout(timer);
  }, [activeTab, loadContent]);

  useEffect(() => {
    if (activeTab !== 'audit') return;
    const timer = window.setTimeout(() => void loadAuditLogs(), 160);
    return () => window.clearTimeout(timer);
  }, [activeTab, loadAuditLogs]);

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

  const handleDisableShare = async (doc: AdminDocumentRecord) => {
    setBusyContentId(doc.id);
    try {
      await api.adminDisableDocumentShare(doc.id);
      toast({ tone: 'success', title: `Disabled public share link for "${doc.title}"` });
      await Promise.all([loadContent(), loadOverview()]);
    } catch (err) {
      toast({
        tone: 'danger',
        title: 'Could not disable share link',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setBusyContentId(null);
    }
  };

  const handleConfirmDeleteDoc = async () => {
    if (!docToDelete) return;
    setDeletingContent(true);
    try {
      await api.adminDeleteDocument(docToDelete.id);
      toast({ tone: 'info', title: `Deleted "${docToDelete.title}"` });
      setDocToDelete(null);
      await Promise.all([loadContent(), loadOverview()]);
    } catch (err) {
      toast({
        tone: 'danger',
        title: 'Could not delete document',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setDeletingContent(false);
    }
  };

  const handleConfirmDeleteOrg = async () => {
    if (!orgToDelete) return;
    setDeletingContent(true);
    try {
      await api.adminDeleteOrg(orgToDelete.id);
      toast({ tone: 'info', title: `Deleted team "${orgToDelete.name}"` });
      setOrgToDelete(null);
      await Promise.all([loadContent(), loadOverview()]);
    } catch (err) {
      toast({
        tone: 'danger',
        title: 'Could not delete team',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setDeletingContent(false);
    }
  };

  const handleRefreshAll = () => {
    void loadOverview();
    if (activeTab === 'users') void loadUsers();
    if (activeTab === 'content') void loadContent();
    if (activeTab === 'audit') void loadAuditLogs();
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
          loading={loadingOverview || loadingUsers || loadingContent || loadingAudit}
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

        {/* Documents & Teams Moderation Tab */}
        {activeTab === 'content' && (
          <div className="mt-6 space-y-6">
            <section className="rounded-lg border border-border bg-surface">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4">
                <div className="relative w-full max-w-sm">
                  <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-ink-tertiary" />
                  <input
                    type="search"
                    value={contentQuery}
                    onChange={(e) => setContentQuery(e.target.value)}
                    placeholder="Search document title, owner, or team…"
                    aria-label="Search documents and teams"
                    className="h-9 w-full rounded-sm border border-border bg-canvas pl-9 pr-3 text-[13px] text-ink placeholder:text-ink-tertiary focus:border-brand focus:bg-surface focus:outline-none"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  {DOC_FILTERS.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setDocFilter(f.id)}
                      className={cn(
                        'cursor-pointer rounded-sm px-2.5 py-1.5 text-[12px] font-medium transition-colors',
                        docFilter === f.id
                          ? 'bg-brand-soft text-brand'
                          : 'text-ink-secondary hover:bg-muted hover:text-ink',
                      )}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              {loadingContent ? (
                <p className="p-6 text-[13.5px] text-ink-secondary">Loading documents…</p>
              ) : documents.length === 0 ? (
                <p className="p-8 text-center text-[14px] text-ink-secondary">
                  No documents match the current filter.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[780px] text-left text-[13px]">
                    <thead className="border-b border-border bg-canvas/60 font-mono text-[11px] uppercase tracking-[0.04em] text-ink-tertiary">
                      <tr>
                        <th className="px-4 py-2.5 font-semibold">Document</th>
                        <th className="px-4 py-2.5 font-semibold">Owner & Team</th>
                        <th className="px-4 py-2.5 font-semibold">Share Policy</th>
                        <th className="px-4 py-2.5 font-semibold">Updated</th>
                        <th className="px-4 py-2.5 text-right font-semibold">Moderation</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {documents.map((doc) => {
                        const busy = busyContentId === doc.id;
                        const isShared = doc.shareMode !== 'off';
                        return (
                          <tr key={doc.id} className="hover:bg-canvas/40">
                            <td className="px-4 py-3">
                              <div className="flex items-center gap-2">
                                <Badge
                                  variant={
                                    doc.type === 'doc'
                                      ? 'brand'
                                      : doc.type === 'pptx'
                                        ? 'warning'
                                        : 'success'
                                  }
                                >
                                  {doc.type === 'doc'
                                    ? 'Doc'
                                    : doc.type === 'pptx'
                                      ? 'Slides'
                                      : 'Board'}
                                </Badge>
                                <span className="truncate font-medium text-ink">{doc.title}</span>
                                {doc.deletedAt && <Badge variant="danger">Trashed</Badge>}
                              </div>
                            </td>
                            <td className="px-4 py-3 text-ink-secondary">
                              <span className="font-medium text-ink">{doc.ownerName}</span>{' '}
                              <span className="text-[12px] text-ink-tertiary">
                                @{doc.ownerUsername}
                              </span>
                              {doc.orgName && (
                                <span className="ml-1.5 inline-flex items-center gap-1 rounded bg-muted px-1.5 py-0.5 text-[11px] text-ink-secondary">
                                  <Building2 className="h-3 w-3" />
                                  {doc.orgName}
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-3">
                              <div className="flex flex-wrap items-center gap-1.5">
                                {isShared ? (
                                  <Badge variant={doc.shareMode === 'editor' ? 'warning' : 'brand'}>
                                    {doc.shareMode === 'editor' ? 'Public Edit' : 'Public View'}
                                  </Badge>
                                ) : (
                                  <Badge variant="neutral">Private</Badge>
                                )}
                                {doc.shareHasPassword && (
                                  <Badge variant="neutral">
                                    <Lock className="mr-1 h-3 w-3" />
                                    Protected
                                  </Badge>
                                )}
                              </div>
                            </td>
                            <td className="px-4 py-3 font-mono text-[11.5px] tabular-nums text-ink-tertiary">
                              {formatRelativeTime(doc.updatedAt)}
                            </td>
                            <td className="px-4 py-3 text-right">
                              <div className="inline-flex items-center justify-end gap-1">
                                {!doc.deletedAt && (
                                  <Link
                                    to={`/doc/${doc.id}`}
                                    className="inline-flex h-7 items-center rounded-sm px-2 text-[12px] text-ink-secondary hover:bg-muted hover:text-ink"
                                    title="Open document"
                                  >
                                    <ExternalLink className="h-3.5 w-3.5" />
                                  </Link>
                                )}
                                {isShared && (
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    disabled={busy}
                                    title="Disable public share link"
                                    aria-label={`Disable share for ${doc.title}`}
                                    onClick={() => void handleDisableShare(doc)}
                                    className="text-warning"
                                  >
                                    <Link2Off className="h-3.5 w-3.5" />
                                  </Button>
                                )}
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  disabled={busy}
                                  title="Delete document permanently"
                                  aria-label={`Delete document ${doc.title}`}
                                  onClick={() => setDocToDelete(doc)}
                                  className="text-danger hover:bg-danger-soft hover:text-danger"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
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

            {/* Teams / Organizations Table */}
            <section className="rounded-lg border border-border bg-surface">
              <div className="flex items-center justify-between border-b border-border px-4 py-3.5">
                <div className="flex items-center gap-2">
                  <Building2 className="h-4 w-4 text-ink-secondary" />
                  <h2 className="font-display text-[16px] font-semibold text-ink">
                    Teams & Organizations
                  </h2>
                  <Badge variant="neutral">{orgs.length}</Badge>
                </div>
              </div>

              {loadingContent ? (
                <p className="p-6 text-[13.5px] text-ink-secondary">Loading teams…</p>
              ) : orgs.length === 0 ? (
                <p className="p-6 text-center text-[13.5px] text-ink-secondary">
                  No teams found.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[680px] text-left text-[13px]">
                    <thead className="border-b border-border bg-canvas/60 font-mono text-[11px] uppercase tracking-[0.04em] text-ink-tertiary">
                      <tr>
                        <th className="px-4 py-2.5 font-semibold">Team</th>
                        <th className="px-4 py-2.5 font-semibold">Owner</th>
                        <th className="px-4 py-2.5 font-semibold">Members & Files</th>
                        <th className="px-4 py-2.5 font-semibold">Created</th>
                        <th className="px-4 py-2.5 text-right font-semibold">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {orgs.map((org) => (
                        <tr key={org.id} className="hover:bg-canvas/40">
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-2.5">
                              <span
                                className="flex h-7 w-7 shrink-0 items-center justify-center rounded text-[11px] font-semibold text-white"
                                style={{ backgroundColor: org.avatarColor }}
                              >
                                {org.name.slice(0, 2).toUpperCase()}
                              </span>
                              <div className="min-w-0">
                                <p className="truncate font-medium text-ink">{org.name}</p>
                                <p className="truncate font-mono text-[11.5px] text-ink-tertiary">
                                  /{org.slug}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3 text-ink-secondary">
                            {org.ownerName}{' '}
                            <span className="text-[12px] text-ink-tertiary">
                              @{org.ownerUsername}
                            </span>
                          </td>
                          <td className="px-4 py-3 font-mono text-[12px] tabular-nums text-ink-secondary">
                            {org.memberCount} members · {org.documentCount} docs
                          </td>
                          <td className="px-4 py-3 font-mono text-[11.5px] tabular-nums text-ink-tertiary">
                            {formatRelativeTime(org.createdAt)}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <Button
                              variant="ghost"
                              size="sm"
                              title="Delete team"
                              aria-label={`Delete team ${org.name}`}
                              onClick={() => setOrgToDelete(org)}
                              className="text-danger hover:bg-danger-soft hover:text-danger"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        )}

        {/* Global Audit Logs Tab */}
        {activeTab === 'audit' && (
          <section className="mt-6 rounded-lg border border-border bg-surface">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4">
              <div className="relative w-full max-w-sm">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-ink-tertiary" />
                <input
                  type="search"
                  value={auditQuery}
                  onChange={(e) => setAuditQuery(e.target.value)}
                  placeholder="Search action, @user, document, or metadata…"
                  aria-label="Search audit logs"
                  className="h-9 w-full rounded-sm border border-border bg-canvas pl-9 pr-3 text-[13px] text-ink placeholder:text-ink-tertiary focus:border-brand focus:bg-surface focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center gap-1">
                {AUDIT_FILTERS.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setAuditFilter(f.id)}
                    className={cn(
                      'cursor-pointer rounded-sm px-2.5 py-1.5 text-[12px] font-medium transition-colors',
                      auditFilter === f.id
                        ? 'bg-brand-soft text-brand'
                        : 'text-ink-secondary hover:bg-muted hover:text-ink',
                    )}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            {loadingAudit ? (
              <p className="p-6 text-[13.5px] text-ink-secondary">Loading audit logs…</p>
            ) : auditLogs.length === 0 ? (
              <p className="p-8 text-center text-[14px] text-ink-secondary">
                No audit events match the current filter.
              </p>
            ) : (
              <ul className="divide-y divide-border">
                {auditLogs.map((log) => {
                  const metaSummary = summarizeAuditMeta(log.metadata);
                  const badgeVariant = log.action.startsWith('admin.')
                    ? 'brand'
                    : log.action.startsWith('permission.')
                      ? 'warning'
                      : log.action.includes('delete')
                        ? 'danger'
                        : 'neutral';
                  return (
                    <li
                      key={log.id}
                      className="flex flex-wrap items-start justify-between gap-3 px-4 py-3 hover:bg-canvas/40"
                    >
                      <div className="flex min-w-0 items-start gap-3">
                        <Avatar
                          name={log.userName}
                          color={log.userAvatarColor}
                          size="sm"
                        />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2 text-[13px]">
                            <span className="font-medium text-ink">{log.userName}</span>
                            <span className="text-[12px] text-ink-tertiary">
                              @{log.userUsername}
                            </span>
                            <Badge variant={badgeVariant}>{log.action}</Badge>
                            {log.documentId && log.documentTitle && (
                              <Link
                                to={`/doc/${log.documentId}`}
                                className="inline-flex items-center gap-1 truncate text-[12.5px] text-brand hover:underline"
                              >
                                <span>{log.documentTitle}</span>
                                <ExternalLink className="h-3 w-3 shrink-0" />
                              </Link>
                            )}
                          </div>
                          {metaSummary && (
                            <p className="mt-1 truncate font-mono text-[11.5px] text-ink-secondary">
                              {metaSummary}
                            </p>
                          )}
                        </div>
                      </div>
                      <span className="shrink-0 font-mono text-[11.5px] tabular-nums text-ink-tertiary">
                        {formatRelativeTime(log.createdAt)}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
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

      <ConfirmModal
        open={Boolean(docToDelete)}
        onClose={() => setDocToDelete(null)}
        onConfirm={handleConfirmDeleteDoc}
        title="Delete document permanently?"
        description={`"${docToDelete?.title ?? ''}" will be permanently removed for the owner and all collaborators.`}
        confirmLabel="Delete forever"
        danger
        loading={deletingContent}
      />

      <ConfirmModal
        open={Boolean(orgToDelete)}
        onClose={() => setOrgToDelete(null)}
        onConfirm={handleConfirmDeleteOrg}
        title="Delete team?"
        description={`Team "${orgToDelete?.name ?? ''}" will be removed. Existing team files will remain in their owners' personal workspaces.`}
        confirmLabel="Delete team"
        danger
        loading={deletingContent}
      />
    </div>
  );
}
