import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { CheckCircle2, ExternalLink, Layers, Loader2, AlertCircle } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { useToast } from '@/components/ui/Toast';

export function VerifyEmailPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user, verifyEmail, resendVerification, devVerification } = useAuth();
  const { toast } = useToast();

  const tokenParam = searchParams.get('token');
  const [email, setEmail] = useState(searchParams.get('email') ?? user?.email ?? '');
  const [code, setCode] = useState('');
  const [status, setStatus] = useState<'idle' | 'verifying' | 'verified' | 'error'>(
    tokenParam ? 'verifying' : 'idle',
  );
  const [error, setError] = useState<string | null>(null);
  const [resending, setResending] = useState(false);

  useEffect(() => {
    if (!email && user?.email) {
      setEmail(user.email);
    }
  }, [email, user?.email]);

  useEffect(() => {
    if (!tokenParam) return;
    let cancelled = false;
    setStatus('verifying');
    setError(null);
    verifyEmail({ token: tokenParam })
      .then(() => {
        if (cancelled) return;
        setStatus('verified');
        toast({ tone: 'success', title: 'Email verified' });
      })
      .catch((err) => {
        if (cancelled) return;
        setStatus('error');
        setError(err instanceof Error ? err.message : 'Verification link is invalid or expired.');
      });
    return () => {
      cancelled = true;
    };
  }, [tokenParam, verifyEmail, toast]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleaned = code.replace(/\s+/g, '');
    if (!/^\d{6}$/.test(cleaned)) {
      setError('Enter the 6-digit verification code from your email.');
      return;
    }
    setStatus('verifying');
    try {
      await verifyEmail({ email: email.trim() || undefined, code: cleaned });
      setStatus('verified');
      toast({ tone: 'success', title: 'Email verified' });
    } catch (err) {
      setStatus('error');
      setError(err instanceof Error ? err.message : 'Invalid verification code.');
    }
  };

  const handleResend = async () => {
    setResending(true);
    setError(null);
    try {
      const res = await resendVerification(email.trim() || undefined);
      if (res.alreadyVerified) {
        setStatus('verified');
        toast({ tone: 'success', title: 'Email is already verified' });
      } else {
        toast({ tone: 'info', title: 'New verification code sent' });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not resend code.');
    } finally {
      setResending(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-canvas px-6 py-12 text-ink">
      <Link to="/" className="mb-8 flex items-center gap-2.5">
        <Layers className="h-5 w-5 text-brand" strokeWidth={1.75} />
        <span className="font-display text-[18px] font-semibold tracking-tight text-ink">
          CollabStudio
        </span>
      </Link>

      <div className="w-full max-w-md rounded-xl border border-border bg-surface p-6 shadow-sm sm:p-8">
        {status === 'verified' ? (
          <div className="text-center">
            <CheckCircle2 className="mx-auto h-10 w-10 text-success" strokeWidth={1.75} />
            <h1 className="mt-4 font-display text-[22px] font-semibold text-ink">
              Email verified
            </h1>
            <p className="mt-2 text-[14px] text-ink-secondary">
              Your email address is confirmed and your workspace is ready
            </p>
            <Button
              variant="primary"
              size="lg"
              className="mt-6 w-full"
              onClick={() => navigate(user ? '/' : '/auth', { replace: true })}
            >
              {user ? 'Open workspace' : 'Sign in'}
            </Button>
          </div>
        ) : status === 'verifying' && tokenParam ? (
          <div className="py-6 text-center">
            <Loader2 className="mx-auto h-7 w-7 animate-spin text-brand" />
            <h1 className="mt-4 font-display text-[20px] font-semibold text-ink">
              Verifying your email…
            </h1>
          </div>
        ) : (
          <>
            <div className="mb-5">
              <h1 className="font-display text-[22px] font-semibold tracking-[-0.015em] text-ink">
                Confirm your email
              </h1>
              <p className="mt-1.5 text-[14px] text-ink-secondary">
                Please open your email inbox{email ? ` (${email})` : ''} to confirm your account.
              </p>
            </div>

            <div className="mb-5 rounded-md border border-border bg-canvas px-3.5 py-3 text-[13px] text-ink-secondary">
              <p className="font-medium text-ink">Check your email to get the 6-digit code</p>
              <p className="mt-1 leading-relaxed">
                Enter the 6-digit code from the email below, or click the confirmation link inside
                the message. Check your Spam or Junk folder if it hasn&apos;t arrived yet.
              </p>
              {email.toLowerCase().endsWith('@gmail.com') && (
                <a
                  href="https://mail.google.com"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-2 inline-flex items-center gap-1 font-medium text-brand hover:underline"
                >
                  <span>Open Gmail</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
            </div>

            {devVerification && (
              <div className="mb-5 rounded-md border border-border bg-canvas px-3.5 py-3 text-[13px] text-ink">
                <p className="font-medium text-ink-secondary">Your 6-digit verification code</p>
                <p className="mt-1 font-mono text-[16px] font-semibold tracking-wider text-ink tabular-nums">
                  {devVerification.code}
                </p>
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="mb-5 flex items-start gap-2 rounded-sm bg-danger-soft px-3.5 py-2.5 text-[13px] font-medium text-danger"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
              {!user && (
                <Input
                  label="Email address"
                  type="email"
                  placeholder="you@gmail.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              )}
              <Input
                label="6-digit verification code"
                placeholder="000000"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                className="text-center font-mono text-[20px] font-semibold tracking-[0.28em] tabular-nums"
                autoFocus
              />
              <Button
                type="submit"
                variant="primary"
                size="lg"
                loading={status === 'verifying'}
                className="mt-1 w-full"
              >
                Verify &amp; sign in
              </Button>
            </form>

            <div className="mt-5 flex items-center justify-between border-t border-border pt-4 text-[13px]">
              <button
                type="button"
                onClick={handleResend}
                disabled={resending}
                className="cursor-pointer font-medium text-brand hover:underline disabled:opacity-50"
              >
                {resending ? 'Sending…' : 'Resend code'}
              </button>
              <Link to={user ? '/' : '/auth'} className="text-ink-secondary hover:text-ink">
                {user ? 'Back to workspace' : 'Back to sign in'}
              </Link>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
