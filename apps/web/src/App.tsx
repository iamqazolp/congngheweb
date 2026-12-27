import { useEffect, useState, type ReactNode } from 'react';
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
  useParams,
} from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { ToastProvider } from '@/components/ui/Toast';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import { I18nProvider } from '@/context/I18nContext';
import { CommandPaletteModal } from '@/components/studio/CommandPaletteModal';
import { ShortcutsModal } from '@/components/studio/ShortcutsModal';
import { AuthPage } from '@/pages/AuthPage';
import { DashboardPage } from '@/pages/DashboardPage';
import { AccountPage } from '@/pages/AccountPage';
import { AdminPage } from '@/pages/AdminPage';
import { EditorPage } from '@/pages/EditorPage';
import { ShareResolvePage } from '@/pages/ShareResolvePage';
import { VerifyEmailPage } from '@/pages/VerifyEmailPage';
import { ResetPasswordPage } from '@/pages/ResetPasswordPage';

function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-canvas text-ink-secondary">
        <Loader2 className="h-6 w-6 animate-spin text-brand" />
        <p className="mt-3 text-[14px]">Loading CollabStudio…</p>
      </div>
    );
  }

  if (!user) {
    const redirect = `${location.pathname}${location.search}`;
    const target =
      redirect && redirect !== '/'
        ? `/auth?redirect=${encodeURIComponent(redirect)}`
        : '/auth';
    return <Navigate to={target} replace />;
  }

  if (!user.isGuest && !user.emailVerified) {
    return <Navigate to={`/verify-email?email=${encodeURIComponent(user.email)}`} replace />;
  }

  return <>{children}</>;
}

function RequireAdmin({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-canvas text-ink-secondary">
        <Loader2 className="h-6 w-6 animate-spin text-brand" />
        <p className="mt-3 text-[14px]">Loading CollabStudio…</p>
      </div>
    );
  }
  if (!user) {
    return <Navigate to="/auth?redirect=%2Fadmin" replace />;
  }
  if (user.systemRole !== 'admin') {
    return <Navigate to="/" replace />;
  }
  return <>{children}</>;
}

function LegacyDocRedirect() {
  const { id } = useParams<{ id: string }>();
  const location = useLocation();
  return <Navigate to={`/doc/${id ?? ''}${location.search}`} replace />;
}

function GlobalShortcutsOverlay() {
  const { user } = useAuth();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        if (!user) return;
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
        return;
      }

      const target = e.target as HTMLElement | null;
      const inEditable =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (e.key === '?' && !e.metaKey && !e.ctrlKey && !e.altKey && !inEditable) {
        e.preventDefault();
        setShortcutsOpen((prev) => !prev);
      }
    };

    const onOpenPalette = () => {
      if (user) setPaletteOpen(true);
    };
    const onOpenShortcuts = () => setShortcutsOpen(true);

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('collab:open-palette', onOpenPalette);
    window.addEventListener('collab:open-shortcuts', onOpenShortcuts);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('collab:open-palette', onOpenPalette);
      window.removeEventListener('collab:open-shortcuts', onOpenShortcuts);
    };
  }, [user]);

  return (
    <>
      <CommandPaletteModal
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        onOpenShortcuts={() => setShortcutsOpen(true)}
      />
      <ShortcutsModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
    </>
  );
}

export function App() {
  return (
    <I18nProvider>
      <ToastProvider>
        <AuthProvider>
          <BrowserRouter>
            <GlobalShortcutsOverlay />
            <Routes>
              <Route path="/auth" element={<AuthPage />} />
              <Route path="/login" element={<Navigate to="/auth?mode=login" replace />} />
              <Route path="/register" element={<Navigate to="/auth?mode=register" replace />} />
              <Route path="/verify-email" element={<VerifyEmailPage />} />
              <Route path="/reset-password" element={<ResetPasswordPage />} />
              <Route path="/share/:token" element={<ShareResolvePage />} />
              <Route
                path="/"
                element={
                  <RequireAuth>
                    <DashboardPage />
                  </RequireAuth>
                }
              />
              <Route
                path="/account"
                element={
                  <RequireAuth>
                    <AccountPage />
                  </RequireAuth>
                }
              />
              <Route
                path="/admin"
                element={
                  <RequireAdmin>
                    <AdminPage />
                  </RequireAdmin>
                }
              />
              <Route
                path="/doc/:id"
                element={
                  <RequireAuth>
                    <EditorPage />
                  </RequireAuth>
                }
              />
              <Route path="/docs/:id" element={<LegacyDocRedirect />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </BrowserRouter>
        </AuthProvider>
      </ToastProvider>
    </I18nProvider>
  );
}

export default App;
