'use client';

import { createContext, useContext, useState, useEffect, useCallback, ReactNode } from 'react';
import { useRouter } from 'next/navigation';

const API = 'http://localhost:8000';

export interface AuthUser {
  id: string;
  email: string;
  display_name: string;
}

interface AuthState {
  user: AuthUser | null;
  accessToken: string | null;
  isLoading: boolean;
}

interface AuthContext extends AuthState {
  login: (email: string, password: string) => Promise<void>;
  signup: (email: string, password: string, displayName?: string) => Promise<void>;
  logout: () => Promise<void>;
  getToken: () => string | null;
}

const Ctx = createContext<AuthContext | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ user: null, accessToken: null, isLoading: true });
  const router = useRouter();

  const setAuth = (token: string | null, user: AuthUser | null) =>
    setState({ user, accessToken: token, isLoading: false });

  // On mount: try to restore session via refresh cookie (3s timeout so we never hang)
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    (async () => {
      try {
        const res = await fetch(`${API}/auth/refresh`, {
          method: 'POST', credentials: 'include', signal: controller.signal,
        });
        clearTimeout(timer);
        if (res.ok) {
          const data = await res.json();
          setAuth(data.access_token, data.user);
        } else {
          setAuth(null, null);
        }
      } catch {
        clearTimeout(timer);
        setAuth(null, null);
      }
    })();
    return () => { clearTimeout(timer); controller.abort(); };
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const res = await fetch(`${API}/auth/login`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || 'Login failed');
    setAuth(data.access_token, data.user);
    router.push('/');
  }, [router]);

  const signup = useCallback(async (email: string, password: string, displayName?: string) => {
    const res = await fetch(`${API}/auth/signup`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, display_name: displayName || '' }),
    });
    const data = await res.json();
    if (!res.ok) {
      // FastAPI validation errors come as {detail: [{msg: '...'}]}
      const msg = Array.isArray(data.detail)
        ? data.detail.map((e: { msg: string }) => e.msg.replace('Value error, ', '')).join('. ')
        : data.detail || 'Signup failed';
      throw new Error(msg);
    }
    setAuth(data.access_token, data.user);
    router.push('/');
  }, [router]);

  const logout = useCallback(async () => {
    await fetch(`${API}/auth/logout`, { method: 'POST', credentials: 'include' });
    setAuth(null, null);
    router.push('/login');
  }, [router]);

  const getToken = useCallback(() => state.accessToken, [state.accessToken]);

  return (
    <Ctx.Provider value={{ ...state, login, signup, logout, getToken }}>
      {children}
    </Ctx.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
