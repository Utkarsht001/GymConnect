import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';

interface User {
  id: string;
  email: string;
  name: string;
  phone?: string;
  salary?: number;
  role: 'CUSTOMER' | 'GYM_OWNER' | 'ADMIN' | 'EMPLOYEE';
  avatar?: string;
  gym?: any;
}

interface AuthContextType {
  user: User | null;
  token: string | null;
  loading: boolean;
  sessionError: string | null;
  login: (token: string, user: User) => void;
  logout: () => void;
  clearSessionError: () => void;
  updateUserGym: (gym: any) => void;
  apiFetch: (url: string, options?: RequestInit) => Promise<any>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const TOKEN_KEY = 'fithub_token';
const USER_KEY = 'fithub_user';

const getApiBaseUrl = (): string =>
  import.meta.env.VITE_API_URL
    ? import.meta.env.VITE_API_URL.replace(/\/+$/, '')
    : (import.meta.env.DEV ? 'http://localhost:5000' : 'https://gym-connect-8xvg.vercel.app');

const isTokenStructurallyValid = (rawToken: string | null): boolean => {
  if (!rawToken) return false;
  const cleaned = rawToken.trim().replace(/^"|"$/g, '');
  if (!cleaned || cleaned === 'null' || cleaned === 'undefined') return false;
  const parts = cleaned.split('.');
  if (parts.length !== 3) return false;
  try {
    const base64Url = parts[1];
    const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
    const jsonPayload = decodeURIComponent(
      atob(base64)
        .split('')
        .map((c) => `%${(`00${c.charCodeAt(0).toString(16)}`).slice(-2)}`)
        .join('')
    );
    const parsed = JSON.parse(jsonPayload);
    if (typeof parsed?.exp === 'number' && parsed.exp * 1000 <= Date.now() + 5000) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
};

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const tokenRef = useRef<string | null>(null);

  const clearStoredSession = useCallback((reason?: string) => {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    tokenRef.current = null;
    setToken(null);
    setUser(null);
    if (reason) {
      setSessionError(reason);
    }
  }, []);

  const clearSessionError = useCallback(() => {
    setSessionError(null);
  }, []);

  const login = useCallback((newToken: string, newUser: User) => {
    const cleaned = newToken.trim().replace(/^"|"$/g, '');
    localStorage.setItem(TOKEN_KEY, cleaned);
    localStorage.setItem(USER_KEY, JSON.stringify(newUser));
    tokenRef.current = cleaned;
    setToken(cleaned);
    setUser(newUser);
    setSessionError(null);
  }, []);

  const logout = useCallback(() => {
    clearStoredSession();
    setSessionError(null);
  }, [clearStoredSession]);

  const updateUserGym = useCallback((gym: any) => {
    setUser((prev) => {
      if (!prev) return prev;
      const updatedUser = { ...prev, gym };
      localStorage.setItem(USER_KEY, JSON.stringify(updatedUser));
      return updatedUser;
    });
  }, []);

  // Initialize from localStorage and validate session with server
  useEffect(() => {
    const rawToken = localStorage.getItem(TOKEN_KEY);
    const rawUser = localStorage.getItem(USER_KEY);

    if (!rawToken || !rawUser) {
      setLoading(false);
      return;
    }

    const cleanedToken = rawToken.trim().replace(/^"|"$/g, '');
    let parsedUser: User | null = null;
    try {
      parsedUser = JSON.parse(rawUser);
    } catch {
      parsedUser = null;
    }

    if (!parsedUser || !isTokenStructurallyValid(cleanedToken)) {
      clearStoredSession('Your previous session expired. Please sign in again.');
      setLoading(false);
      return;
    }

    tokenRef.current = cleanedToken;
    setToken(cleanedToken);
    setUser(parsedUser);
    setLoading(false);

    // Background session verification & sliding token renewal (catches JWT_SECRET rotation or revocation)
    let cancelled = false;
    fetch(`${getApiBaseUrl()}/api/auth/me`, {
      headers: { Authorization: `Bearer ${cleanedToken}` }
    })
      .then(async (res) => {
        if (cancelled) return;
        if (res.status === 401 || res.status === 403) {
          clearStoredSession('Your session has expired or is no longer valid. Please sign in again.');
          return;
        }
        if (!res.ok) return;
        const data = await res.json();
        if (cancelled || !data?.id) return;
        const { refreshedToken, ...freshUser } = data;
        if (typeof refreshedToken === 'string' && refreshedToken.split('.').length === 3) {
          localStorage.setItem(TOKEN_KEY, refreshedToken);
          tokenRef.current = refreshedToken;
          setToken(refreshedToken);
        }
        localStorage.setItem(USER_KEY, JSON.stringify(freshUser));
        setUser(freshUser);
      })
      .catch(() => {
        // Ignore transient offline/network errors during background check
      });

    return () => {
      cancelled = true;
    };
  }, [clearStoredSession]);

  // Global helper to query backend with correct Bearer header & auto session cleanup
  const apiFetch = useCallback(async (url: string, options: RequestInit = {}) => {
    const headers = new Headers(options.headers || {});

    const stored = tokenRef.current || localStorage.getItem(TOKEN_KEY);
    const activeToken = stored ? stored.trim().replace(/^"|"$/g, '') : '';
    const hasBearerToken = Boolean(activeToken && activeToken !== 'null' && activeToken !== 'undefined');
    if (hasBearerToken) {
      headers.set('Authorization', `Bearer ${activeToken}`);
    }

    if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }

    const API_BASE_URL = getApiBaseUrl();

    // 15-second timeout prevention for serverless/cold starts
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 15000);
    const signal = options.signal || controller.signal;

    try {
      const response = await fetch(`${API_BASE_URL}${url}`, {
        ...options,
        headers,
        signal
      });
      clearTimeout(timeoutId);

      const contentType = response.headers.get('content-type');
      let data: any = {};
      if (contentType && contentType.includes('application/json')) {
        data = await response.json();
      } else {
        const text = await response.text();
        data = { error: text || `Server error (${response.status})` };
      }

      if (!response.ok) {
        const errMsg = data.error || data.message || `Request failed with status ${response.status}`;
        // If our Bearer token was rejected as invalid/expired, clear stale session immediately
        if (
          hasBearerToken &&
          (response.status === 401 ||
            (response.status === 403 && /invalid or expired token|no token provided|authentication required/i.test(errMsg)))
        ) {
          clearStoredSession('Your session has expired. Please sign in again.');
          throw new Error('Your session has expired. Please sign in again.');
        }
        throw new Error(errMsg);
      }
      return data;
    } catch (err: any) {
      clearTimeout(timeoutId);
      if (err.name === 'AbortError') {
        throw new Error('Request timed out. Please check your network connection and retry.');
      }
      if (err.name === 'TypeError' && err.message?.includes('fetch')) {
        throw new Error('Unable to connect to GymConnect servers. Please retry in a moment.');
      }
      throw err;
    }
  }, [clearStoredSession]);

  return (
    <AuthContext.Provider value={{ user, token, loading, sessionError, login, logout, clearSessionError, updateUserGym, apiFetch }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
