import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type {
  LoginRequest,
  RegisterRequest,
  UserPublic,
  UserStats,
} from '@collabstudio/shared';
import { api, ApiError, getStoredToken, setStoredToken } from '@/lib/api';

export interface AuthStats extends UserStats {
  snapshotCount?: number;
  ownedDocs?: number;
  sharedDocs?: number;
  starredDocs?: number;
  folders?: number;
  snapshots?: number;
}

interface AuthContextValue {
  user: UserPublic | null;
  stats: AuthStats | null;
  token: string | null;
  loading: boolean;
  login: (data: LoginRequest) => Promise<void>;
  register: (data: RegisterRequest) => Promise<void>;
  logout: () => Promise<void>;
  refreshMe: () => Promise<void>;
  setUserAndStats: (user: UserPublic, stats?: AuthStats | null) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserPublic | null>(null);
  const [stats, setStats] = useState<AuthStats | null>(null);
  const [token, setToken] = useState<string | null>(() => getStoredToken());
  const [loading, setLoading] = useState(true);

  const refreshMe = useCallback(async () => {
    try {
      const res = await api.me();
      setUser(res.user);
      setStats((res.stats as AuthStats) ?? null);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setStoredToken(null);
        setToken(null);
        setUser(null);
        setStats(null);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // Avoid spurious unauthenticated 401 console errors on /auth when no token is stored.
    if (!getStoredToken() && window.location.pathname === '/auth') {
      setLoading(false);
      return;
    }
    void refreshMe();
  }, [refreshMe]);

  const login = useCallback(async (data: LoginRequest) => {
    const res = await api.login(data);
    if (res.token) {
      setStoredToken(res.token);
      setToken(res.token);
    }
    setUser(res.user);
    setStats((res.stats as AuthStats) ?? null);
    // Fetch fresh stats if backend omitted them in login response
    if (!res.stats) {
      try {
        const me = await api.me();
        setUser(me.user);
        setStats((me.stats as AuthStats) ?? null);
      } catch {
        // Keep login result
      }
    }
  }, []);

  const register = useCallback(async (data: RegisterRequest) => {
    const res = await api.register(data);
    if (res.token) {
      setStoredToken(res.token);
      setToken(res.token);
    }
    setUser(res.user);
    setStats((res.stats as AuthStats) ?? null);
    if (!res.stats) {
      try {
        const me = await api.me();
        setUser(me.user);
        setStats((me.stats as AuthStats) ?? null);
      } catch {
        // Keep register result
      }
    }
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.logout();
    } catch {
      // Proceed clearing local state even if network request fails
    }
    setStoredToken(null);
    setToken(null);
    setUser(null);
    setStats(null);
  }, []);

  const setUserAndStats = useCallback((nextUser: UserPublic, nextStats?: AuthStats | null) => {
    setUser(nextUser);
    if (nextStats !== undefined) {
      setStats(nextStats);
    }
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      stats,
      token,
      loading,
      login,
      register,
      logout,
      refreshMe,
      setUserAndStats,
    }),
    [user, stats, token, loading, login, register, logout, refreshMe, setUserAndStats],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
}
