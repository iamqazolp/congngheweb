import { useEffect, useState, type FormEvent } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  FileText,
  KeyRound,
  Layers,
  MailCheck,
  PenTool,
  Presentation,
  RefreshCw,
  UserRound,
} from 'lucide-react';
import {
  ForgotPasswordRequestSchema,
  LoginRequestSchema,
  RegisterRequestSchema,
  type DevEmailCodeHint,
} from '@collabstudio/shared';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { useToast } from '@/components/ui/Toast';
import { cn } from '@/lib/utils';

type AuthMode = 'login' | 'register' | 'verify' | 'forgot' | 'reset';

function sanitizeRedirect(raw: string | null): string {
  if (!raw) return '/';
  if (raw.startsWith('/') && !raw.startsWith('//')) return raw;
  return '/';
}

const CAPABILITIES = [
  {
    icon: FileText,
    color: 'text-doc',
    title: 'Collaborative Documents',
    detail: 'TipTap rich prose with live CRDT cursors, offline persistence, and clean exports.',
  },
  {
    icon: Presentation,
    color: 'text-pptx',
    title: '16:9 Slide Decks',
    detail: 'Multi-user stage editing, fullscreen present mode, and native .pptx export.',
  },
  {
    icon: PenTool,
    color: 'text-whiteboard',
    title: 'Infinite Whiteboards',
    detail: 'Shapes, sticky notes, arrows, freehand pen, eraser, and crisp SVG/PNG downloads.',
  },
];

function GoogleMark() {
  return (
    <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
      />
    </svg>
  );
}

export function AuthPage({ defaultMode = 'login' }: { defaultMode?: 'login' | 'register' }) {
  const {
    user,
    loading,
    login,
    register,
    verifyEmail,
    resendVerification,
    continueAsGuest,
    devVerification,
  } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const redirectTo = sanitizeRedirect(searchParams.get('redirect'));
  const shareNote = redirectTo.startsWith('/share/');
  const oauthErrorParam = searchParams.get('oauthError');

  const [mode, setMode] = useState<AuthMode>(() => {
    const param = searchParams.get('mode');
    if (param === 'register' || param === 'signup') return 'register';
    if (param === 'login' || param === 'signin') return 'login';
    if (param === 'forgot') return 'forgot';
    return defaultMode;
  });

  // Auth providers availability
  const [googleEnabled, setGoogleEnabled] = useState(false);
  const [googleHint, setGoogleHint] = useState<string | null>(null);

  // Login fields
  const [emailOrUsername, setEmailOrUsername] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  // Register fields
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [registerPassword, setRegisterPassword] = useState('');

  // Email verification step fields
  const [verifyEmailAddr, setVerifyEmailAddr] = useState('');
  const [verifyCode, setVerifyCode] = useState('');
  const [verifyNotice, setVerifyNotice] = useState<string | null>(null);
  const [resendingCode, setResendingCode] = useState(false);

  // Forgot / Reset password fields
  const [forgotEmail, setForgotEmail] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [resetConfirmPassword, setResetConfirmPassword] = useState('');
  const [devResetHint, setDevResetHint] = useState<DevEmailCodeHint | null>(null);
  const [resetDone, setResetDone] = useState(false);

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(oauthErrorParam);
  const [submitting, setSubmitting] = useState(false);
  const [guestSubmitting, setGuestSubmitting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api
      .authProviders()
      .then((res) => {
        if (!cancelled) setGoogleEnabled(res.googleEnabled);
      })
      .catch(() => {
        // Default to false if unavailable
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!loading && user) {
    return <Navigate to={redirectTo} replace />;
  }

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setFieldErrors({});
    setFormError(null);
    setGoogleHint(null);
    if (next !== 'verify') {
      setVerifyNotice(null);
    }
    if (next !== 'reset') {
      setResetDone(false);
    }
  };

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setFieldErrors({});
    setFormError(null);

    const parsed = LoginRequestSchema.safeParse({
      emailOrUsername,
      password: loginPassword,
    });
    if (!parsed.success) {
      const nextErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? '');
        if (key && !nextErrors[key]) nextErrors[key] = issue.message;
      }
      setFieldErrors(nextErrors);
      return;
    }

    setSubmitting(true);
    try {
      await login(parsed.data);
      toast({ tone: 'success', title: 'Signed in' });
      navigate(redirectTo, { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.code === 'EMAIL_NOT_VERIFIED') {
        const details = err.details as { email?: string } | undefined;
        const targetEmail =
          details?.email ?? (emailOrUsername.includes('@') ? emailOrUsername.trim() : '');
        setVerifyEmailAddr(targetEmail);
        setVerifyCode('');
        setVerifyNotice(
          'Your email is not verified yet. Enter the 6-digit code from your inbox or request a new code.',
        );
        setFormError(null);
        setMode('verify');
        return;
      }
      setFormError(err instanceof Error ? err.message : 'Invalid credentials.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegister = async (e: FormEvent) => {
    e.preventDefault();
    setFieldErrors({});
    setFormError(null);

    const parsed = RegisterRequestSchema.safeParse({
      email,
      username,
      displayName,
      password: registerPassword,
    });
    if (!parsed.success) {
      const nextErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? '');
        if (key && !nextErrors[key]) nextErrors[key] = issue.message;
      }
      setFieldErrors(nextErrors);
      return;
    }

    setSubmitting(true);
    try {
      const res = await register(parsed.data);
      if (res.verificationRequired) {
        setVerifyEmailAddr(res.email ?? parsed.data.email.trim());
        setVerifyCode('');
        setVerifyNotice(null);
        setMode('verify');
        toast({
          tone: 'info',
          title: 'Verification code sent',
          description: 'Enter the 6-digit code sent to your email to finish creating your account.',
        });
        return;
      }
      toast({ tone: 'success', title: 'Account created' });
      navigate(redirectTo, { replace: true });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not create account.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifySubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFieldErrors({});
    setFormError(null);

    const cleaned = verifyCode.replace(/\s+/g, '');
    if (!/^\d{6}$/.test(cleaned)) {
      setFieldErrors({ verifyCode: 'Enter the 6-digit verification code' });
      return;
    }

    setSubmitting(true);
    try {
      await verifyEmail({
        email: verifyEmailAddr.trim() || undefined,
        code: cleaned,
      });
      toast({ tone: 'success', title: 'Email verified' });
      navigate(redirectTo, { replace: true });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Invalid verification code.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendVerifyCode = async () => {
    if (!verifyEmailAddr.trim()) {
      setFormError('Enter your email address first.');
      return;
    }
    setResendingCode(true);
    setFormError(null);
    try {
      const res = await resendVerification(verifyEmailAddr.trim());
      if (res.alreadyVerified) {
        toast({ tone: 'success', title: 'Email is already verified. Sign in to continue.' });
        setEmailOrUsername(verifyEmailAddr.trim());
        switchMode('login');
      } else {
        setVerifyNotice('A fresh 6-digit code was sent to your inbox.');
        toast({ tone: 'info', title: 'New verification code sent' });
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not resend code.');
    } finally {
      setResendingCode(false);
    }
  };

  const handleGoogleContinue = () => {
    setFormError(null);
    if (!googleEnabled) {
      setGoogleHint(
        'Google OAuth is ready on the server — set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in Wrangler secrets or .dev.vars to activate live Google sign-in.',
      );
      return;
    }
    window.location.href = `/api/auth/google?redirect=${encodeURIComponent(redirectTo)}`;
  };

  const handleGuestContinue = async () => {
    setFormError(null);
    setGuestSubmitting(true);
    try {
      await continueAsGuest();
      toast({
        tone: 'info',
        title: 'Signed in as Guest',
        description: 'Upgrade to a full account anytime to keep your files permanently.',
      });
      navigate(redirectTo, { replace: true });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not start guest session.');
    } finally {
      setGuestSubmitting(false);
    }
  };

  const handleForgotSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFieldErrors({});
    setFormError(null);

    const parsed = ForgotPasswordRequestSchema.safeParse({ email: forgotEmail });
    if (!parsed.success) {
      setFieldErrors({ forgotEmail: parsed.error.issues[0]?.message ?? 'Enter a valid email' });
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.forgotPassword(parsed.data);
      setDevResetHint(res.devReset ?? null);
      setResetCode('');
      setResetNewPassword('');
      setResetConfirmPassword('');
      setMode('reset');
      toast({ tone: 'info', title: 'Reset code sent' });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not send reset code.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFieldErrors({});
    setFormError(null);

    if (!/^\d{6}$/.test(resetCode.trim())) {
      setFieldErrors({ resetCode: 'Enter the 6-digit code sent to your email' });
      return;
    }
    if (resetNewPassword.length < 8) {
      setFieldErrors({ resetNewPassword: 'Password must be at least 8 characters' });
      return;
    }
    if (resetNewPassword !== resetConfirmPassword) {
      setFieldErrors({ resetConfirmPassword: 'Passwords do not match' });
      return;
    }

    setSubmitting(true);
    try {
      await api.resetPassword({
        email: forgotEmail.trim(),
        code: resetCode.trim(),
        newPassword: resetNewPassword,
      });
      setResetDone(true);
      setDevResetHint(null);
      setEmailOrUsername(forgotEmail.trim());
      setLoginPassword('');
      toast({ tone: 'success', title: 'Password updated' });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not reset password.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-canvas text-ink lg:grid lg:grid-cols-12">
      {/* Left editorial panel */}
      <section className="flex flex-col justify-between border-b border-border bg-surface px-6 py-10 sm:px-10 lg:col-span-6 lg:border-b-0 lg:border-r lg:px-14 lg:py-14">
        <div className="flex items-center gap-2.5">
          <Layers className="h-5 w-5 text-brand" strokeWidth={1.75} />
          <span className="font-display text-[19px] font-bold tracking-tight text-ink">
            CollabStudio
          </span>
        </div>

        <div className="my-10 max-w-lg lg:my-0">
          <h1 className="font-display text-[32px] font-bold leading-[1.12] tracking-[-0.025em] text-ink sm:text-[40px]">
            One studio for docs, decks, and whiteboards.
          </h1>
          <p className="mt-4 text-[15px] leading-relaxed text-ink-secondary">
            Real-time, local-first collaboration built on CRDT sync, team workspaces, granular
            permissions, and version snapshots — with zero data loss when you go offline.
          </p>

          <ul className="mt-10 divide-y divide-border border-t border-border">
            {CAPABILITIES.map(({ icon: Icon, color, title, detail }) => (
              <li key={title} className="flex items-start gap-3.5 py-4">
                <Icon className={cn('mt-0.5 h-5 w-5 shrink-0', color)} strokeWidth={1.75} />
                <div>
                  <p className="text-[14px] font-semibold text-ink">{title}</p>
                  <p className="mt-0.5 text-[14px] text-ink-secondary">{detail}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>

        <p className="font-mono text-[11px] uppercase tracking-[0.04em] text-ink-tertiary">
          Local-first · Yjs CRDT · Team Workspaces · Granular RBAC
        </p>
      </section>

      {/* Right form panel */}
      <main className="flex items-center justify-center px-6 py-12 sm:px-10 lg:col-span-6 lg:px-14">
        <div className="w-full max-w-md rounded-lg border border-border bg-surface p-6 shadow-sm sm:p-8">
          {mode === 'verify' ? (
            <>
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="mb-4 inline-flex cursor-pointer items-center gap-1.5 text-[13px] font-medium text-ink-secondary hover:text-ink"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back to sign in
              </button>

              <div className="mb-5">
                <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg bg-brand-soft text-brand">
                  <MailCheck className="h-5 w-5" strokeWidth={1.75} />
                </div>
                <h2 className="font-display text-[22px] font-semibold tracking-[-0.015em] text-ink">
                  Verify your email
                </h2>
                <p className="mt-1.5 text-[14px] text-ink-secondary">
                  Please open your email inbox for{' '}
                  <span className="font-medium text-ink">{verifyEmailAddr || 'your account'}</span>{' '}
                  to confirm your registration.
                </p>
              </div>

              <div className="mb-5 rounded-md border border-border bg-canvas px-3.5 py-3 text-[13px] text-ink-secondary">
                <p className="font-medium text-ink">Check your email to get the 6-digit code</p>
                <p className="mt-1 leading-relaxed">
                  Enter the 6-digit code from the email below, or click the verification link
                  inside the message. If you don&apos;t see it, check your Spam or Junk folder.
                </p>
                {verifyEmailAddr.toLowerCase().endsWith('@gmail.com') && (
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
                  <p
                    data-testid="dev-verification-code"
                    className="mt-1 font-mono text-[16px] font-semibold tracking-wider text-ink tabular-nums"
                  >
                    {devVerification.code}
                  </p>
                </div>
              )}

              {verifyNotice && (
                <div
                  role="status"
                  className="mb-4 rounded-sm bg-brand-soft px-3.5 py-2.5 text-[13px] text-brand"
                >
                  {verifyNotice}
                </div>
              )}

              {formError && (
                <div
                  role="alert"
                  className="mb-4 rounded-sm bg-danger-soft px-3.5 py-2.5 text-[13px] font-medium text-danger"
                >
                  {formError}
                </div>
              )}

              <form onSubmit={handleVerifySubmit} className="flex flex-col gap-4" noValidate>
                {!verifyEmailAddr && (
                  <Input
                    label="Email address"
                    type="email"
                    placeholder="you@gmail.com"
                    value={verifyEmailAddr}
                    onChange={(e) => setVerifyEmailAddr(e.target.value)}
                  />
                )}
                <Input
                  label="6-digit verification code"
                  data-testid="verify-code-input"
                  placeholder="000000"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={verifyCode}
                  onChange={(e) => setVerifyCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  error={fieldErrors.verifyCode}
                  className="text-center font-mono text-[20px] font-semibold tracking-[0.28em] tabular-nums"
                  autoFocus
                />
                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  loading={submitting}
                  className="mt-1 w-full"
                >
                  Verify &amp; sign in
                </Button>
              </form>

              <div className="mt-5 flex items-center justify-between border-t border-border pt-4 text-[13px]">
                <button
                  type="button"
                  onClick={() => void handleResendVerifyCode()}
                  disabled={resendingCode}
                  className="inline-flex cursor-pointer items-center gap-1.5 font-medium text-brand hover:underline disabled:opacity-50"
                >
                  <RefreshCw className={cn('h-3.5 w-3.5', resendingCode && 'animate-spin')} />
                  <span>{resendingCode ? 'Sending…' : 'Resend code'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => switchMode('register')}
                  className="cursor-pointer text-ink-secondary hover:text-ink"
                >
                  Use another email
                </button>
              </div>
            </>
          ) : mode === 'forgot' || mode === 'reset' ? (
            <>
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="mb-4 inline-flex cursor-pointer items-center gap-1.5 text-[13px] font-medium text-ink-secondary hover:text-ink"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back to sign in
              </button>

              {resetDone ? (
                <div className="py-4 text-center">
                  <CheckCircle2 className="mx-auto h-10 w-10 text-success" strokeWidth={1.75} />
                  <h2 className="mt-4 font-display text-[22px] font-bold text-ink">
                    Password updated
                  </h2>
                  <p className="mt-2 text-[14px] text-ink-secondary">
                    You can now sign in with your new password.
                  </p>
                  <Button
                    variant="primary"
                    size="lg"
                    className="mt-6 w-full"
                    onClick={() => switchMode('login')}
                  >
                    Continue to sign in
                  </Button>
                </div>
              ) : mode === 'forgot' ? (
                <>
                  <div className="mb-6">
                    <div className="mb-2 inline-flex items-center gap-1.5 text-brand">
                      <KeyRound className="h-4 w-4" strokeWidth={1.75} />
                      <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.04em]">
                        Password Recovery
                      </span>
                    </div>
                    <h2 className="font-display text-[24px] font-bold tracking-[-0.02em] text-ink">
                      Forgot your password?
                    </h2>
                    <p className="mt-1.5 text-[14px] text-ink-secondary">
                      Enter your account email and we will send a 6-digit reset code.
                    </p>
                  </div>

                  {formError && (
                    <div
                      role="alert"
                      className="mb-5 rounded-sm bg-danger-soft px-3.5 py-2.5 text-[13px] font-medium text-danger"
                    >
                      {formError}
                    </div>
                  )}

                  <form onSubmit={handleForgotSubmit} className="flex flex-col gap-4" noValidate>
                    <Input
                      label="Account email"
                      type="email"
                      placeholder="you@gmail.com"
                      autoComplete="email"
                      value={forgotEmail}
                      onChange={(e) => setForgotEmail(e.target.value)}
                      error={fieldErrors.forgotEmail}
                      autoFocus
                    />
                    <Button
                      type="submit"
                      variant="primary"
                      size="lg"
                      loading={submitting}
                      className="mt-1 w-full"
                    >
                      Send reset code
                    </Button>
                  </form>
                </>
              ) : (
                <>
                  <div className="mb-5">
                    <h2 className="font-display text-[24px] font-bold tracking-[-0.02em] text-ink">
                      Enter reset code
                    </h2>
                    <p className="mt-1.5 text-[14px] text-ink-secondary">
                      Check <span className="font-medium text-ink">{forgotEmail}</span> for your
                      6-digit code and choose a new password.
                    </p>
                  </div>

                  {devResetHint && (
                    <div className="mb-5 rounded-md border border-border bg-brand-soft px-3.5 py-3 text-[13px] text-ink">
                      <p className="font-semibold text-brand">Local mail preview</p>
                      <p className="mt-1 text-ink-secondary">
                        Reset code:{' '}
                        <span className="font-mono font-bold text-ink">{devResetHint.code}</span>
                      </p>
                    </div>
                  )}

                  {formError && (
                    <div
                      role="alert"
                      className="mb-5 rounded-sm bg-danger-soft px-3.5 py-2.5 text-[13px] font-medium text-danger"
                    >
                      {formError}
                    </div>
                  )}

                  <form onSubmit={handleResetSubmit} className="flex flex-col gap-4" noValidate>
                    <Input
                      label="6-digit reset code"
                      placeholder="123456"
                      inputMode="numeric"
                      maxLength={6}
                      value={resetCode}
                      onChange={(e) => setResetCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      error={fieldErrors.resetCode}
                      autoFocus
                    />
                    <Input
                      label="New password"
                      type="password"
                      placeholder="At least 8 characters"
                      autoComplete="new-password"
                      value={resetNewPassword}
                      onChange={(e) => setResetNewPassword(e.target.value)}
                      error={fieldErrors.resetNewPassword}
                    />
                    <Input
                      label="Confirm new password"
                      type="password"
                      placeholder="Repeat new password"
                      autoComplete="new-password"
                      value={resetConfirmPassword}
                      onChange={(e) => setResetConfirmPassword(e.target.value)}
                      error={fieldErrors.resetConfirmPassword}
                    />
                    <Button
                      type="submit"
                      variant="primary"
                      size="lg"
                      loading={submitting}
                      className="mt-1 w-full"
                    >
                      Reset password
                    </Button>
                  </form>
                </>
              )}
            </>
          ) : (
            <>
              <div className="mb-6">
                <h2 className="font-display text-[24px] font-bold tracking-[-0.02em] text-ink">
                  {mode === 'login' ? 'Sign in to your workspace' : 'Create your account'}
                </h2>
                <p className="mt-1.5 text-[14px] text-ink-secondary">
                  {shareNote
                    ? 'Sign in, register, or continue as a guest to open the shared file.'
                    : mode === 'login'
                      ? 'Access your documents, slide decks, whiteboards, and teams.'
                      : 'Sign up with Gmail or email and verify your account.'}
                </p>
              </div>

              <div
                role="tablist"
                aria-label="Authentication mode"
                className="mb-5 grid grid-cols-2 rounded-md bg-muted p-1"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'login'}
                  onClick={() => switchMode('login')}
                  className={cn(
                    'cursor-pointer rounded-sm py-2 text-[13px] font-medium transition-colors',
                    mode === 'login'
                      ? 'bg-surface text-ink shadow-sm'
                      : 'text-ink-secondary hover:text-ink',
                  )}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'register'}
                  onClick={() => switchMode('register')}
                  className={cn(
                    'cursor-pointer rounded-sm py-2 text-[13px] font-medium transition-colors',
                    mode === 'register'
                      ? 'bg-surface text-ink shadow-sm'
                      : 'text-ink-secondary hover:text-ink',
                  )}
                >
                  Create Account
                </button>
              </div>

              {formError && (
                <div
                  role="alert"
                  className="mb-4 rounded-sm bg-danger-soft px-3.5 py-2.5 text-[13px] font-medium text-danger"
                >
                  {formError}
                </div>
              )}

              {googleHint && (
                <div
                  role="status"
                  className="mb-4 rounded-sm bg-warning-soft px-3.5 py-2.5 text-[12px] text-warning"
                >
                  {googleHint}
                </div>
              )}

              {mode === 'login' ? (
                <form onSubmit={handleLogin} className="flex flex-col gap-4" noValidate>
                  <Input
                    label="Email or username"
                    placeholder="you@gmail.com or alex"
                    autoComplete="username"
                    value={emailOrUsername}
                    onChange={(e) => setEmailOrUsername(e.target.value)}
                    error={fieldErrors.emailOrUsername}
                    autoFocus
                  />
                  <div>
                    <div className="mb-1.5 flex items-center justify-between">
                      <label
                        htmlFor="login-password-input"
                        className="text-[13px] font-medium text-ink"
                      >
                        Password
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setForgotEmail(emailOrUsername.includes('@') ? emailOrUsername : '');
                          switchMode('forgot');
                        }}
                        className="cursor-pointer text-[12px] font-medium text-brand hover:underline"
                      >
                        Forgot password?
                      </button>
                    </div>
                    <Input
                      id="login-password-input"
                      type="password"
                      placeholder="Enter your password"
                      autoComplete="current-password"
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      error={fieldErrors.password}
                    />
                  </div>
                  <Button
                    type="submit"
                    variant="primary"
                    size="lg"
                    loading={submitting}
                    className="mt-1 w-full"
                  >
                    Sign in
                  </Button>
                </form>
              ) : (
                <form onSubmit={handleRegister} className="flex flex-col gap-4" noValidate>
                  <Input
                    label="Display name"
                    placeholder="Alex Morgan"
                    autoComplete="name"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    error={fieldErrors.displayName}
                    autoFocus
                  />
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <Input
                      label="Username"
                      placeholder="alex.morgan"
                      autoComplete="username"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      error={fieldErrors.username}
                    />
                    <Input
                      label="Email"
                      type="email"
                      placeholder="alex@gmail.com"
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      error={fieldErrors.email}
                    />
                  </div>
                  <Input
                    label="Password"
                    type="password"
                    placeholder="At least 8 characters"
                    autoComplete="new-password"
                    value={registerPassword}
                    onChange={(e) => setRegisterPassword(e.target.value)}
                    error={fieldErrors.password}
                  />
                  <Button
                    type="submit"
                    variant="primary"
                    size="lg"
                    loading={submitting}
                    className="mt-1 w-full"
                  >
                    Create account
                  </Button>
                </form>
              )}

              {/* Divider + Google OAuth & Guest Mode */}
              <div className="my-5 flex items-center gap-3">
                <div className="h-px flex-1 bg-border" />
                <span className="font-mono text-[11px] uppercase tracking-[0.04em] text-ink-tertiary">
                  or continue with
                </span>
                <div className="h-px flex-1 bg-border" />
              </div>

              <div className="flex flex-col gap-2.5">
                <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  className="w-full"
                  onClick={handleGoogleContinue}
                >
                  <GoogleMark />
                  <span>Continue with Google</span>
                </Button>

                <Button
                  type="button"
                  variant="ghost"
                  size="md"
                  loading={guestSubmitting}
                  className="w-full border border-border"
                  onClick={handleGuestContinue}
                >
                  <UserRound className="h-4 w-4 text-ink-secondary" strokeWidth={1.75} />
                  <span>Continue as Guest (No account)</span>
                </Button>
              </div>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
