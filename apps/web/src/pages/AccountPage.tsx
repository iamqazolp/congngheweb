import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Activity,
  ArrowLeft,
  Check,
  KeyRound,
  LogOut,
  User as UserIcon,
} from 'lucide-react';
import { AVATAR_COLORS, type ActivityLog } from '@collabstudio/shared';
import { api } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { useToast } from '@/components/ui/Toast';
import { cn, formatRelativeTime } from '@/lib/utils';

function formatActionLabel(action: string): string {
  return action
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function AccountPage() {
  const { user, stats, logout, setUserAndStats, refreshMe } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();

  // Profile form state
  const [displayName, setDisplayName] = useState(user?.displayName ?? '');
  const [bio, setBio] = useState(user?.bio ?? '');
  const [avatarColor, setAvatarColor] = useState(user?.avatarColor ?? AVATAR_COLORS[0]);
  const [savingProfile, setSavingProfile] = useState(false);

  // Password form state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [savingPassword, setSavingPassword] = useState(false);

  // Activity log state
  const [logs, setLogs] = useState<ActivityLog[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(true);

  useEffect(() => {
    void refreshMe();
  }, [refreshMe]);

  useEffect(() => {
    if (user) {
      setDisplayName(user.displayName);
      setBio(user.bio ?? '');
      setAvatarColor(user.avatarColor);
    }
  }, [user]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoadingLogs(true);
      try {
        const res = await api.myActivity();
        if (!cancelled) setLogs(res.activities ?? []);
      } catch {
        if (!cancelled) setLogs([]);
      } finally {
        if (!cancelled) setLoadingLogs(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = displayName.trim();
    if (!trimmed) {
      toast({ tone: 'danger', title: 'Display name is required' });
      return;
    }
    setSavingProfile(true);
    try {
      const res = await api.updateProfile({
        displayName: trimmed,
        bio: bio.trim(),
        avatarColor,
      });
      setUserAndStats(res.user, res.stats ?? stats);
      toast({ tone: 'success', title: 'Profile updated' });
    } catch (err) {
      toast({
        tone: 'danger',
        title: 'Could not update profile',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    setPasswordError(null);
    if (!currentPassword) {
      setPasswordError('Enter your current password.');
      return;
    }
    if (newPassword.length < 8) {
      setPasswordError('New password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('New passwords do not match.');
      return;
    }
    setSavingPassword(true);
    try {
      await api.updateProfile({ currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      toast({ tone: 'success', title: 'Password updated' });
    } catch (err) {
      setPasswordError(err instanceof Error ? err.message : 'Unable to update password.');
    } finally {
      setSavingPassword(false);
    }
  };

  const handleSignOut = async () => {
    await logout();
    navigate('/auth', { replace: true });
  };

  const ownedCount = stats?.ownedDocuments ?? stats?.ownedDocs ?? 0;
  const sharedCount = stats?.sharedDocuments ?? stats?.sharedDocs ?? 0;
  const folderCount = stats?.folderCount ?? stats?.folders ?? 0;
  const snapshotCount = stats?.snapshotCount ?? stats?.snapshots ?? 0;

  return (
    <div className="min-h-screen bg-canvas text-ink">
      {/* Top Header */}
      <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b border-border bg-surface px-4 sm:px-6">
        <div className="flex items-center gap-3">
          <Link to="/">
            <Button variant="ghost" size="sm" leftIcon={<ArrowLeft className="h-4 w-4" />}>
              Workspace
            </Button>
          </Link>
          <span className="h-4 w-px bg-border" aria-hidden="true" />
          <span className="font-display text-[16px] font-semibold text-ink">Account</span>
        </div>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => void handleSignOut()}
          leftIcon={<LogOut className="h-4 w-4" />}
        >
          Sign out
        </Button>
      </header>

      <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6 sm:py-10">
        {/* Page Heading */}
        <div className="flex flex-wrap items-center gap-4">
          <Avatar
            name={displayName || user?.displayName || 'U'}
            color={avatarColor}
            size="lg"
            className="h-14 w-14 text-[18px]"
          />
          <div className="min-w-0">
            <h1 className="font-display text-[28px] font-bold leading-tight tracking-[-0.02em] text-ink">
              {displayName || user?.displayName}
            </h1>
            <p className="mt-0.5 text-[14px] text-ink-secondary">
              @{user?.username} · {user?.email}
            </p>
          </div>
        </div>

        {/* Overview Stats Row — clean hairline grid, zero nested cards */}
        <section
          aria-label="Workspace overview"
          className="mt-8 grid grid-cols-2 divide-y divide-border rounded-lg border border-border bg-surface sm:grid-cols-4 sm:divide-x sm:divide-y-0"
        >
          {[
            { label: 'Owned Files', value: ownedCount },
            { label: 'Shared With Me', value: sharedCount },
            { label: 'Folders', value: folderCount },
            { label: 'Snapshots', value: snapshotCount },
          ].map((stat) => (
            <div key={stat.label} className="px-5 py-4">
              <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.04em] text-ink-tertiary">
                {stat.label}
              </p>
              <p className="mt-1 font-display text-[28px] font-bold leading-none tabular-nums text-ink">
                {stat.value}
              </p>
            </div>
          ))}
        </section>

        {/* Profile & Security */}
        <div className="mt-10 grid grid-cols-1 gap-8 lg:grid-cols-12">
          {/* Profile */}
          <section className="rounded-lg border border-border bg-surface p-6 lg:col-span-7">
            <div className="flex items-center gap-2">
              <UserIcon className="h-4 w-4 text-ink-secondary" strokeWidth={1.75} />
              <h2 className="font-display text-[20px] font-semibold text-ink">Profile</h2>
            </div>
            <p className="mt-1 text-[14px] text-ink-secondary">
              Visible to collaborators inside shared documents and chat.
            </p>

            <form onSubmit={handleSaveProfile} className="mt-6 flex flex-col gap-5">
              <Input
                label="Display name"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                maxLength={64}
              />

              <div className="flex flex-col gap-1.5">
                <label htmlFor="profile-bio" className="text-[13px] font-medium text-ink">
                  Bio
                </label>
                <textarea
                  id="profile-bio"
                  rows={3}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  maxLength={280}
                  placeholder="Role, team, or what you're working on…"
                  className="w-full resize-none rounded-sm border border-border bg-surface px-3 py-2 text-[14px] text-ink placeholder:text-ink-tertiary transition-colors hover:border-border-strong focus:border-brand focus:outline-2 focus:outline-offset-0 focus:outline-brand/20"
                />
                <span className="self-end font-mono text-[11px] tabular-nums text-ink-tertiary">
                  {bio.length}/280
                </span>
              </div>

              <div className="flex flex-col gap-2">
                <span className="text-[13px] font-medium text-ink">Avatar color</span>
                <div className="flex flex-wrap items-center gap-2.5">
                  {AVATAR_COLORS.map((swatch) => {
                    const selected = avatarColor.toLowerCase() === swatch.toLowerCase();
                    return (
                      <button
                        key={swatch}
                        type="button"
                        onClick={() => setAvatarColor(swatch)}
                        aria-label={`Select avatar color ${swatch}`}
                        style={{ backgroundColor: swatch }}
                        className={cn(
                          'flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-white transition-transform',
                          'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand',
                          selected && 'ring-2 ring-ink ring-offset-2 ring-offset-surface',
                        )}
                      >
                        {selected && <Check className="h-4 w-4" strokeWidth={2.5} />}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex justify-end border-t border-border pt-4">
                <Button type="submit" variant="primary" size="md" loading={savingProfile}>
                  Save profile
                </Button>
              </div>
            </form>
          </section>

          {/* Security */}
          <section className="rounded-lg border border-border bg-surface p-6 lg:col-span-5">
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-ink-secondary" strokeWidth={1.75} />
              <h2 className="font-display text-[20px] font-semibold text-ink">Security</h2>
            </div>
            <p className="mt-1 text-[14px] text-ink-secondary">
              Update your account password.
            </p>

            <form onSubmit={handleChangePassword} className="mt-6 flex flex-col gap-4">
              <Input
                label="Current password"
                type="password"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
              />
              <Input
                label="New password"
                type="password"
                autoComplete="new-password"
                placeholder="At least 8 characters"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
              />
              <Input
                label="Confirm new password"
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                error={passwordError ?? undefined}
              />
              <div className="flex justify-end border-t border-border pt-4">
                <Button type="submit" variant="outline" size="md" loading={savingPassword}>
                  Update password
                </Button>
              </div>
            </form>
          </section>
        </div>

        {/* Recent Activity Log */}
        <section className="mt-8 rounded-lg border border-border bg-surface p-6">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-ink-secondary" strokeWidth={1.75} />
            <h2 className="font-display text-[20px] font-semibold text-ink">Recent Activity</h2>
          </div>

          {loadingLogs ? (
            <p className="mt-4 text-[14px] text-ink-secondary">Loading activity…</p>
          ) : logs.length === 0 ? (
            <p className="mt-4 text-[14px] text-ink-secondary">
              No activity recorded yet. Create or edit a file to see updates here.
            </p>
          ) : (
            <ul className="mt-4 divide-y divide-border">
              {logs.map((log) => (
                <li
                  key={log.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-3"
                >
                  <div className="min-w-0">
                    <p className="text-[14px] text-ink">
                      <span className="font-medium">{formatActionLabel(log.action)}</span>
                      {log.documentTitle && (
                        <>
                          {' '}
                          —{' '}
                          {log.documentId ? (
                            <Link
                              to={`/doc/${encodeURIComponent(log.documentId)}`}
                              className="font-medium text-brand hover:underline"
                            >
                              {log.documentTitle}
                            </Link>
                          ) : (
                            <span className="font-medium">{log.documentTitle}</span>
                          )}
                        </>
                      )}
                    </p>
                  </div>
                  <time className="shrink-0 font-mono text-[11px] tabular-nums text-ink-tertiary">
                    {formatRelativeTime(log.createdAt)}
                  </time>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>
    </div>
  );
}
