import { useState, type FormEvent } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { FileText, Layers, PenTool, Presentation } from 'lucide-react';
import { LoginRequestSchema, RegisterRequestSchema } from '@collabstudio/shared';
import { useAuth } from '@/context/AuthContext';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { useToast } from '@/components/ui/Toast';
import { cn } from '@/lib/utils';

type AuthMode = 'login' | 'register';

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
    detail: 'Shapes, sticky notes, arrows, freehand pen, and crisp SVG/PNG downloads.',
  },
];

export function AuthPage({ defaultMode = 'login' }: { defaultMode?: AuthMode }) {
  const { user, loading, login, register } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const redirectTo = sanitizeRedirect(searchParams.get('redirect'));
  const shareNote = redirectTo.startsWith('/share/');

  const [mode, setMode] = useState<AuthMode>(() => {
    const param = searchParams.get('mode');
    if (param === 'register' || param === 'signup') return 'register';
    if (param === 'login' || param === 'signin') return 'login';
    return defaultMode;
  });

  // Login fields
  const [emailOrUsername, setEmailOrUsername] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  // Register fields
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [registerPassword, setRegisterPassword] = useState('');

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (!loading && user) {
    return <Navigate to={redirectTo} replace />;
  }

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setFieldErrors({});
    setFormError(null);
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
      await register(parsed.data);
      toast({ tone: 'success', title: 'Account created' });
      navigate(redirectTo, { replace: true });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not create account.');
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
            Real-time, local-first collaboration built on CRDT sync, granular permissions, and
            version snapshots — with zero data loss when you go offline.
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
          Local-first · Yjs CRDT · Granular RBAC
        </p>
      </section>

      {/* Right form panel */}
      <main className="flex items-center justify-center px-6 py-12 sm:px-10 lg:col-span-6 lg:px-14">
        <div className="w-full max-w-md rounded-lg border border-border bg-surface p-6 shadow-sm sm:p-8">
          <div className="mb-6">
            <h2 className="font-display text-[24px] font-bold tracking-[-0.02em] text-ink">
              {mode === 'login' ? 'Sign in to your workspace' : 'Create your account'}
            </h2>
            <p className="mt-1.5 text-[14px] text-ink-secondary">
              {shareNote
                ? 'Sign in or create an account to open the shared file.'
                : mode === 'login'
                  ? 'Access your documents, slide decks, and whiteboards.'
                  : 'Get started with your personal collaborative studio.'}
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Authentication mode"
            className="mb-6 grid grid-cols-2 rounded-md bg-muted p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'login'}
              onClick={() => switchMode('login')}
              className={cn(
                'cursor-pointer rounded-sm py-2 text-[13px] font-medium transition-colors',
                mode === 'login' ? 'bg-surface text-ink shadow-sm' : 'text-ink-secondary hover:text-ink',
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
                mode === 'register' ? 'bg-surface text-ink shadow-sm' : 'text-ink-secondary hover:text-ink',
              )}
            >
              Create Account
            </button>
          </div>

          {formError && (
            <div
              role="alert"
              className="mb-5 rounded-sm bg-danger-soft px-3.5 py-2.5 text-[13px] font-medium text-danger"
            >
              {formError}
            </div>
          )}

          {mode === 'login' ? (
            <form onSubmit={handleLogin} className="flex flex-col gap-4" noValidate>
              <Input
                label="Email or username"
                placeholder="you@example.com or alex"
                autoComplete="username"
                value={emailOrUsername}
                onChange={(e) => setEmailOrUsername(e.target.value)}
                error={fieldErrors.emailOrUsername}
                autoFocus
              />
              <Input
                label="Password"
                type="password"
                placeholder="Enter your password"
                autoComplete="current-password"
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                error={fieldErrors.password}
              />
              <Button
                type="submit"
                variant="primary"
                size="lg"
                loading={submitting}
                className="mt-2 w-full"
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
                  placeholder="alex@example.com"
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
                className="mt-2 w-full"
              >
                Create account
              </Button>
            </form>
          )}
        </div>
      </main>
    </div>
  );
}
