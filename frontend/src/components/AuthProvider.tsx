"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { authApi, getAccessToken, getAdminToken, socialApi } from "@/lib/api";
import type { CurrentUser } from "@/lib/types";

interface AuthContextValue {
  user: CurrentUser | null;
  loading: boolean;
  isAuthenticated: boolean;
  login: (email: string, password: string) => Promise<void>;
  loginWithGoogle: (credential: string) => Promise<void>;
  register: (
    email: string,
    password: string,
    displayName: string,
  ) => Promise<void>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    if (!getAccessToken() || getAdminToken()) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const me = await authApi.me();
      setUser(me);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;

    (async () => {
      // Defer the first state update out of the synchronous effect body.
      await Promise.resolve();
      if (cancelled) return;

      if (!getAccessToken() || getAdminToken()) {
        setUser(null);
        setLoading(false);
        return;
      }

      try {
        const me = await authApi.me();
        if (!cancelled) setUser(me);
      } catch {
        if (!cancelled) setUser(null);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const handleAuthChange = () => {
      void refresh();
    };
    window.addEventListener("netpnl:auth_change", handleAuthChange);
    window.addEventListener("storage", handleAuthChange);
    return () => {
      window.removeEventListener("netpnl:auth_change", handleAuthChange);
      window.removeEventListener("storage", handleAuthChange);
    };
  }, [refresh]);

  const loginWithGoogle = useCallback(async (credential: string) => {
    await authApi.loginWithGoogle(credential);
    const me = await authApi.me();
    setUser(me);
  }, []);

  const login = useCallback(
    async (email: string, password: string) => {
      await authApi.login({ email, password });
      const me = await authApi.me();
      setUser(me);
    },
    [],
  );

  const register = useCallback(
    async (email: string, password: string, displayName: string) => {
      await authApi.register({
        email,
        password,
        display_name: displayName,
      });
      const me = await authApi.me();
      setUser(me);
    },
    [],
  );

  const logout = useCallback(async () => {
    await authApi.logout();
    setUser(null);
  }, []);

  const value = useMemo(
    () => ({
      user,
      loading,
      isAuthenticated: Boolean(user),
      login,
      loginWithGoogle,
      register,
      logout,
      refresh,
    }),
    [user, loading, login, loginWithGoogle, register, logout, refresh],
  );

  // Keep user online in Redis presence cache ONLY while tab/app is actively visible
  useEffect(() => {
    if (!user) return;
    const isHidden = () =>
      typeof document !== "undefined" &&
      (document.hidden || document.visibilityState === "hidden");

    const beat = () => {
      if (isHidden()) return;
      void socialApi.heartbeat().catch(() => {});
    };

    const goOffline = () => {
      socialApi.markOffline();
    };

    const handleVisibilityChange = () => {
      if (isHidden()) {
        goOffline();
      } else {
        beat();
      }
    };

    beat();
    const interval = setInterval(beat, 30_000);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("pagehide", goOffline);
    window.addEventListener("netpnl-app-pause", goOffline);
    window.addEventListener("netpnl-app-resume", beat);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("pagehide", goOffline);
      window.removeEventListener("netpnl-app-pause", goOffline);
      window.removeEventListener("netpnl-app-resume", beat);
    };
  }, [user]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used inside <AuthProvider>");
  }
  return context;
}
