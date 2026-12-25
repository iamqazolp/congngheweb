import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { CheckCircle2, KeyRound, Layers, AlertCircle } from 'lucide-react';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { useToast } from '@/components/ui/Toast';

export function ResetPasswordPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { toast } = useToast();

  const tokenParam = searchParams.get('token') ?? '';
  const [email, setEmail] = useState(searchParams.get('email') ?? '');
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (newPassword.length < 8) {
      setError('New password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    if (!tokenParam && (!email.trim() || !/^\d{6}$/.test(code.trim()))) {
      setError('Enter your email address and the 6-digit reset code.');
      return;
    }

    setSubmitting(true);
    try {
      await api.resetPassword({
        ...(tokenParam ? { token: tokenParam } : { email: email.trim(), code: code.trim() }),
        newPassword,
      });
      setDone(true);
      toast({ tone: 'success', title: 'Password updated' });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not reset password.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-canvas px-6 py-12 text-ink">
      <Link to="/" className="mb-8 flex items-center gap-2.5">
        <Layers className="h-5 w-5 text-brand" strokeWidth={1.75} />
        <span className="font-display text-[19px] font-bold tracking-tight text-ink">
          CollabStudio
        </span>
      </Link>

      <div className="w-full max-w-md rounded-lg border border-border bg-surface p-6 shadow-sm sm:p-8">
        {done ? (
          <div className="text-center">
            <CheckCircle2 className="mx-auto h-10 w-10 text-success" strokeWidth={1.75} />
            <h1 className="mt-4 font-display text-[22px] font-bold text-ink">
              Password reset complete
            </h1>
            <p className="mt-2 text-[14px] text-ink-secondary">
              Your password has been updated and previous sessions were signed out.
            </p>
            <Button
              variant="primary"
              size="lg"
              className="mt-6 w-full"
              onClick={() => navigate('/auth?mode=login', { replace: true })}
            >
              Sign in with new password
            </Button>
          </div>
        ) : (
          <>
            <div className="mb-6">
              <div className="mb-3 inline-flex items-center gap-2 text-brand">
                <KeyRound className="h-5 w-5" strokeWidth={1.75} />
                <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.04em]">
                  Password Recovery
                </span>
              </div>
              <h1 className="font-display text-[24px] font-bold tracking-[-0.02em] text-ink">
                Choose a new password
              </h1>
              <p className="mt-1.5 text-[14px] text-ink-secondary">
                {tokenParam
                  ? 'Enter your new password below to finish resetting your account.'
                  : 'Enter the 6-digit code sent to your email along with your new password.'}
              </p>
            </div>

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
              {!tokenParam && (
                <>
                  <Input
                    label="Email address"
                    type="email"
                    placeholder="you@gmail.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                  <Input
                    label="6-digit reset code"
                    placeholder="123456"
                    inputMode="numeric"
                    maxLength={6}
                    value={code}
                    onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  />
                </>
              )}
              <Input
                label="New password"
                type="password"
                placeholder="At least 8 characters"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                autoFocus
              />
              <Input
                label="Confirm new password"
                type="password"
                placeholder="Repeat new password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
              />
              <Button
                type="submit"
                variant="primary"
                size="lg"
                loading={submitting}
                className="mt-1 w-full"
              >
                Update password
              </Button>
            </form>

            <div className="mt-5 border-t border-border pt-4 text-center text-[13px]">
              <Link to="/auth?mode=login" className="text-ink-secondary hover:text-ink">
                Back to sign in
              </Link>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
