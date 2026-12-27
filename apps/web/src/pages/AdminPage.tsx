import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  ArrowLeft,
  CheckCircle2,
  Database,
  FileText,
  FolderKanban,
  HardDrive,
  Mail,
  RefreshCw,
  ShieldCheck,
  Users,
} from 'lucide-react';
import type { AdminOverviewResponse } from '@collabstudio/shared';
import { api } from '@/lib/api';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';
import { cn } from '@/lib/utils';

type AdminTab = 'overview' | 'users' | 'content' | 'audit';

const TABS: Array<{ id: AdminTab; label: string; icon: typeof ShieldCheck }> = [
  { id: 'overview', label: 'Overview', icon: ShieldCheck },
  { id: 'users', label: 'Users', icon: Users },
  { id: 'content', label: 'Documents & Teams', icon: FolderKanban },
  { id: 'audit', label: 'Audit Logs', icon: Activity },
];

export function AdminPage() {
  const { toast } = useToast();
  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [overview, setOverview] = useState<AdminOverviewResponse | null>(null);
  const [loadingOverview, setLoadingOverview] = useState(true);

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

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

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
          loading={loadingOverview}
          leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
          onClick={() => void loadOverview()}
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

        {activeTab !== 'overview' && (
          <div className="mt-6 rounded-lg border border-border bg-surface p-8 text-center text-[14px] text-ink-secondary">
            Loading section…
          </div>
        )}
      </main>
    </div>
  );
}
