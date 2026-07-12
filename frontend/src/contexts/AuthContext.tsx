"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { usePathname } from "next/navigation";
import { api } from "@/lib/api";

interface UserProfile {
  id: string;
  email?: string;
  nickname: string;
  avatar: string | null;
  membership?: string;
  credits?: number;
  isAdmin?: boolean;
}

type AuthErrorResponse = {
  error?: string;
  message?: string;
};

interface AuthContextType {
  user: UserProfile | null;
  loading: boolean;
  isAuthenticated: boolean;
  authMode: "dev" | "local" | null;
  initializationRequired: boolean;
  login: (emailOrPhone: string, password: string) => Promise<void>;
  register: (data: { email?: string; phone?: string; password: string; nickname?: string }) => Promise<void>;
  setupInitialAdmin: (data: { phone: string; password: string; nickname?: string }) => Promise<void>;
  logout: () => void;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const PUBLIC_PATHS = ["/login"];
const LOCAL_LOGOUT_KEY = "agv_local_logged_out";

function redirectToLogin(service?: string) {
  if (typeof window === "undefined") return;
  const nextPath = service ? new URL(service, window.location.origin).pathname : window.location.pathname;
  if (!window.location.pathname.startsWith("/login")) {
    window.location.href = `/login?next=${encodeURIComponent(nextPath)}`;
  }
}

function setupAuthInterceptor() {
  if (typeof window === "undefined") return;

  type WrappedFetch = typeof window.fetch & { __agvAuthWrapped?: boolean };
  const originalFetch = window.fetch as WrappedFetch;
  if (originalFetch.__agvAuthWrapped) return;

  const wrappedFetch: typeof window.fetch = async (...args) => {
    const response = await originalFetch(...args);
    if (response.status === 401) {
      const url =
        typeof args[0] === "string"
          ? args[0]
          : args[0] instanceof Request
            ? args[0].url
            : String(args[0]);
      if (url.includes("/api/")) {
        redirectToLogin(window.location.href);
        return new Promise<Response>(() => {});
      }
    }
    return response;
  };

  (wrappedFetch as WrappedFetch).__agvAuthWrapped = true;
  window.fetch = wrappedFetch;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [authMode, setAuthMode] = useState<"dev" | "local" | null>(null);
  const [initializationRequired, setInitializationRequired] = useState(false);
  const pathname = usePathname();

  const fetchProfile = useCallback(async () => {
    try {
      const profile = await api.getProfile() as UserProfile & AuthErrorResponse;
      if (!profile || profile.error) {
        throw new Error(profile?.error || profile?.message || "Unauthorized");
      }
      setUser(profile);
      return true;
    } catch {
      setUser(null);
      api.setToken(null);
      return false;
    }
  }, []);

  useEffect(() => {
    setupAuthInterceptor();
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function init() {
      let mode: "dev" | "local" = "local";
      try {
        const config = await api.getAuthConfig();
        mode = config.authMode;
        setInitializationRequired(config.initializationRequired);
      } catch {
        // 后端不可达时保持安全的本地账号模式。
      }

      if (cancelled) return;
      setAuthMode(mode);

      if (mode === "dev") {
        try {
          const existing = typeof window !== "undefined" ? localStorage.getItem("access_token") : null;
          if (existing) {
            const ok = await fetchProfile();
            if (ok) {
              setLoading(false);
              return;
            }
          }
          const result = await api.devLogin();
          setUser(result.user);
        } catch {
          setUser(null);
        }
        setLoading(false);
        return;
      }

      const existingToken = typeof window !== "undefined" ? localStorage.getItem("access_token") : null;
      const locallyLoggedOut = typeof window !== "undefined" && localStorage.getItem(LOCAL_LOGOUT_KEY) === "1";
      if (locallyLoggedOut && !existingToken) {
        setUser(null);
        setLoading(false);
        if (!PUBLIC_PATHS.some((p) => pathname.startsWith(p))) {
          redirectToLogin(window.location.href);
        }
        return;
      }

      const ok = await fetchProfile();
      setLoading(false);
      if (!ok && !PUBLIC_PATHS.some((p) => pathname.startsWith(p))) {
        redirectToLogin(window.location.href);
      }
    }

    init();
    return () => {
      cancelled = true;
    };
  }, [fetchProfile, pathname]);

  const login = async (emailOrPhone: string, password: string) => {
    const result = await api.login(emailOrPhone, password);
    localStorage.removeItem(LOCAL_LOGOUT_KEY);
    setUser(result.user);
  };

  const register = async (data: { email?: string; phone?: string; password: string; nickname?: string }) => {
    const result = await api.register(data);
    localStorage.removeItem(LOCAL_LOGOUT_KEY);
    setUser(result.user);
  };

  const setupInitialAdmin = async (data: { phone: string; password: string; nickname?: string }) => {
    const result = await api.setupInitialAdmin(data);
    localStorage.removeItem(LOCAL_LOGOUT_KEY);
    setInitializationRequired(false);
    setUser(result.user);
  };

  const logout = () => {
    api.logout();
    setUser(null);
    if (authMode === "dev") {
      localStorage.removeItem(LOCAL_LOGOUT_KEY);
      api.devLogin().then((r) => setUser(r.user)).catch(() => {});
    } else {
      localStorage.setItem(LOCAL_LOGOUT_KEY, "1");
      redirectToLogin(window.location.origin);
    }
  };

  const refreshProfile = async () => {
    await fetchProfile();
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        isAuthenticated: !!user,
        authMode,
        initializationRequired,
        login,
        register,
        setupInitialAdmin,
        logout,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
