import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AlertCircle, KeyRound, Link2, Loader2, Lock, UserRound } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';

export function ShareResolvePage() {
  const { token } = useParams<{ token: string }>();
  const navigate = useNavigate();
  const { user, loading: authLoading, continueAsGuest } = useAuth();
  const [error, setError] = useState<string | null>(null);
  const [startingGuest, setStartingGuest] = useState(false);

  // Password-protected link state
  const [requiresPassword, setRequiresPassword] = useState(false);
  const [protectedTitle, setProtectedTitle] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [unlocking, setUnlocking] = useState(false);

  useEffect(() => {
    if (!token) {
      setError('Missing share link token.');
      return;
    }
    if (authLoading || !user) return;

    let cancelled = false;
    (async () => {
      try {
        const res = await api.resolveShareToken(token);
        if (cancelled) return;
        if (res.requiresPassword) {
          setRequiresPassword(true);
          setProtectedTitle(res.title ?? 'Protected document');
          return;
        }
        if (res.requiresAuth) {
          navigate(`/auth?redirect=${encodeURIComponent(`/share/${token}`)}`, { replace: true });
          return;
        }
        const docId =
          res.documentId ??
          (res as unknown as { document?: { id?: string } }).document?.id;
        if (!docId) {
          setError('This share link did not resolve to a valid document.');
          return;
        }
        navigate(`/doc/${encodeURIComponent(docId)}?shareToken=${encodeURIComponent(token)}`, {
          replace: true,
        });
      } catch (err) {
        if (cancelled) return;
        if (err instanceof ApiError && err.status === 401) {
          navigate(`/auth?redirect=${encodeURIComponent(`/share/${token}`)}`, { replace: true });
          return;
        }
        setError(
          err instanceof Error
            ? err.message
            : 'This share link is invalid, expired, or has been disabled.',
        );
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [token, user, authLoading, navigate]);

  const handleOpenAsGuest = async () => {
    setStartingGuest(true);
    setError(null);
    try {
      await continueAsGuest();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start guest session.');
      setStartingGuest(false);
    }
  };

  const handleUnlock = async (e: FormEvent) => {
    e.preventDefault();
    if (!token || !password.trim()) return;
    setUnlocking(true);
    setPasswordError(null);
    try {
      const res = await api.unlockShareToken(token, { password: password.trim() });
      const docId =
        res.documentId ?? (res as unknown as { document?: { id?: string } }).document?.id;
      if (!docId) {
        setPasswordError('Could not resolve document after unlock.');
        return;
      }
      navigate(`/doc/${encodeURIComponent(docId)}?shareToken=${encodeURIComponent(token)}`, {
        replace: true,
      });
    } catch (err) {
      setPasswordError(err instanceof Error ? err.message : 'Incorrect password.');
    } finally {
      setUnlocking(false);
    }
  };

  if (!authLoading && !user && !error && token) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas px-6">
        <div className="w-full max-w-md rounded-lg border border-border bg-surface p-8 text-center shadow-sm">
          <div className="mx-auto flex h-10 w-10 items-center justify-center text-brand">
            <Link2 className="h-6 w-6" strokeWidth={1.75} />
          </div>
          <h1 className="mt-4 font-display text-[22px] font-bold text-ink">
            Open shared file
          </h1>
          <p className="mt-2 text-[14px] text-ink-secondary">
            Jump right in as a guest with no account required, or sign in to save this file to
            your workspace.
          </p>
          <div className="mt-6 flex flex-col gap-2.5">
            <Button
              variant="primary"
              size="lg"
              loading={startingGuest}
              className="w-full"
              onClick={() => void handleOpenAsGuest()}
            >
              <UserRound className="h-4 w-4" strokeWidth={1.75} />
              <span>Continue as Guest</span>
            </Button>
            <Button
              variant="secondary"
              size="md"
              className="w-full"
              onClick={() =>
                navigate(`/auth?redirect=${encodeURIComponent(`/share/${token}`)}`, {
                  replace: true,
                })
              }
            >
              Sign in or Create Account
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (requiresPassword && !error) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas px-6">
        <div className="w-full max-w-md rounded-lg border border-border bg-surface p-8 shadow-sm">
          <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-brand-soft text-brand">
            <Lock className="h-5 w-5" strokeWidth={1.75} />
          </div>
          <h1 className="mt-4 text-center font-display text-[22px] font-bold text-ink">
            Password required
          </h1>
          <p className="mt-1.5 text-center text-[14px] text-ink-secondary">
            Enter the password to open <strong className="text-ink">{protectedTitle}</strong>.
          </p>
          <form onSubmit={handleUnlock} className="mt-6 flex flex-col gap-4">
            <Input
              label="Share link password"
              type="password"
              autoFocus
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter link password…"
              error={passwordError ?? undefined}
            />
            <Button
              type="submit"
              variant="primary"
              size="lg"
              loading={unlocking}
              disabled={!password.trim()}
              leftIcon={<KeyRound className="h-4 w-4" />}
              className="w-full"
            >
              Unlock document
            </Button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas px-6">
      <div className="w-full max-w-md rounded-lg border border-border bg-surface p-8 text-center shadow-sm">
        {error ? (
          <>
            <AlertCircle className="mx-auto h-8 w-8 text-danger" strokeWidth={1.75} />
            <h1 className="mt-4 font-display text-[22px] font-bold text-ink">
              Link Unavailable
            </h1>
            <p className="mt-2 text-[14px] text-ink-secondary">{error}</p>
            <Link to="/" className="mt-6 inline-flex">
              <Button variant="primary" size="md">
                Back to workspace
              </Button>
            </Link>
          </>
        ) : (
          <>
            <div className="mx-auto flex h-10 w-10 items-center justify-center text-brand">
              {authLoading ? (
                <Loader2 className="h-6 w-6 animate-spin" />
              ) : (
                <Link2 className="h-6 w-6" strokeWidth={1.75} />
              )}
            </div>
            <h1 className="mt-4 font-display text-[22px] font-bold text-ink">
              Opening shared file…
            </h1>
            <p className="mt-2 text-[14px] text-ink-secondary">
              Verifying link access and loading your workspace permissions.
            </p>
          </>
        )}
      </div>
    </div>
  );
}
