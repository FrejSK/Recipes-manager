import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Navigate, useNavigate } from 'react-router';

import type { Me } from '../shared/api-types';
import { api, ApiError } from './api';
import StatusPage from './pages/StatusPage';

type AuthValue = {
  me: Me | null;
  refresh(): Promise<void>;
  logout(): Promise<void>;
};

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [loaded, setLoaded] = useState(false);
  const navigate = useNavigate();

  const refresh = useCallback(async () => {
    try {
      setMe(await api<Me>('/api/me'));
    } catch (e) {
      if (!(e instanceof ApiError) || e.status !== 401) {
        console.error(e);
      }
      setMe(null);
    } finally {
      setLoaded(true);
    }
  }, []);

  const logout = useCallback(async () => {
    try {
      await api<void>('/api/auth/logout', { method: 'POST' });
    } catch (e) {
      console.error(e);
    }
    setMe(null);
    navigate('/prihlasenie');
  }, [navigate]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const value = useMemo(() => ({ me, refresh, logout }), [me, refresh, logout]);

  if (!loaded) return <p className="container">Načítavam…</p>;
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useMe(): AuthValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useMe must be used inside AuthProvider');
  return ctx;
}

export function AuthGate({ children }: { children: ReactNode }) {
  const { me } = useMe();
  if (!me) return <Navigate to="/prihlasenie" replace />;
  if (me.status !== 'approved') return <StatusPage me={me} />;
  return <>{children}</>;
}
