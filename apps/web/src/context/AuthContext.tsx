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
  DevEmailCodeHint,
  LoginRequest,
  RegisterRequest,
  UpgradeGuestRequest,
  UserPublic,
  UserStats,
  VerifyEmailRequest,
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
  devVerification: DevEmailCodeHint | null;
  login: (data: LoginRequest) => Promise<void>;
  register: (
    data: RegisterRequest,
  ) => Promise<{ verificationRequired?: boolean; email?: string; devVerification?: DevEmailCodeHint }>;
  continueAsGuest: (displayName?: string) => Promise<void>;
  upgradeGuest: (
    data: UpgradeGuestRequest,
  ) => Promise<{ verificationRequired?: boolean; email?: string; devVerification?: DevEmailCodeHint }>;
  verifyEmail: (data: VerifyEmailRequest) => Promise<void>;
  resendVerification: (email?: string) => Promise<{ devVerification?: DevEmailCodeHint; alreadyVerified?: boolean }>;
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
  const [devVerification, setDevVerification] = useState<DevEmailCodeHint | null>(null);

  const refreshMe = useCallback(async () => {
    try {
      const res = await api.me();
      setUser(res.user);
      setStats((res.stats as AuthStats) ?? null);
      if (res.user.emailVerified) {
        setDevVerification(null);
      }
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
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
    const params = new URLSearchParams(window.location.search);
    const isOAuthReturn = params.get('oauth') === '1';
    const isPublicAuthRoute =
      window.location.pathname === '/auth' ||
      window.location.pathname === '/verify-email' ||
      window.location.pathname === '/reset-password';

    if (!getStoredToken() && isPublicAuthRoute && !isOAuthReturn) {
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
    setDevVerification(null);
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
    setDevVerification(res.devVerification ?? null);
    if (res.token && !res.verificationRequired) {
      setStoredToken(res.token);
      setToken(res.token);
      setUser(res.user);
      setStats((res.stats as AuthStats) ?? null);
    } else {
      setStoredToken(null);
      setToken(null);
      setUser(null);
      setStats(null);
    }
    return {
      verificationRequired: Boolean(res.verificationRequired || !res.token),
      email: res.user.email,
      devVerification: res.devVerification,
    };
  }, []);

  const continueAsGuest = useCallback(async (displayName?: string) => {
    const res = await api.loginAsGuest(displayName ? { displayName } : {});
    if (res.token) {
      setStoredToken(res.token);
      setToken(res.token);
    }
    setUser(res.user);
    setStats((res.stats as AuthStats) ?? null);
    setDevVerification(null);
  }, []);

  const upgradeGuest = useCallback(async (data: UpgradeGuestRequest) => {
    const res = await api.upgradeGuest(data);
    setDevVerification(res.devVerification ?? null);
    if (res.verificationRequired) {
      setStoredToken(null);
      setToken(null);
      setUser(null);
      setStats(null);
    } else {
      setUser(res.user);
      setStats((res.stats as AuthStats) ?? null);
    }
    return {
      verificationRequired: Boolean(res.verificationRequired),
      email: res.user.email,
      devVerification: res.devVerification,
    };
  }, []);

  const verifyEmail = useCallback(async (data: VerifyEmailRequest) => {
    const res = await api.verifyEmail(data);
    if (res.token) {
      setStoredToken(res.token);
      setToken(res.token);
    }
    setUser(res.user);
    setStats((res.stats as AuthStats) ?? null);
    setDevVerification(null);
  }, []);

  const resendVerification = useCallback(async (email?: string) => {
    const res = await api.resendVerification(email ? { email } : {});
    if (res.devVerification) {
      setDevVerification(res.devVerification);
    }
    return {
      devVerification: res.devVerification,
      alreadyVerified: res.alreadyVerified,
    };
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
    setDevVerification(null);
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
      devVerification,
      login,
      register,
      continueAsGuest,
      upgradeGuest,
      verifyEmail,
      resendVerification,
      logout,
      refreshMe,
      setUserAndStats,
    }),
    [
      user,
      stats,
      token,
      loading,
      devVerification,
      login,
      register,
      continueAsGuest,
      upgradeGuest,
      verifyEmail,
      resendVerification,
      logout,
      refreshMe,
      setUserAndStats,
    ],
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
