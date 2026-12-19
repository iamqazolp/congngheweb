import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AlertCircle, Link2, Loader2 } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { Button } from '@/components/ui/Button';

export function ShareResolvePage() {
  const { token } = useParams<{ token: string }>();
  const navigate = useNavigate();
  const { user, loading: authLoading } = useAuth();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) {
      setError('Missing share link token.');
      return;
    }
    if (authLoading) return;

    if (!user) {
      navigate(`/auth?redirect=${encodeURIComponent(`/share/${token}`)}`, { replace: true });
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const res = await api.resolveShareToken(token);
        if (cancelled) return;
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
