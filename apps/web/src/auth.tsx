import { createContext, useContext, useEffect, useRef, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, getMe, setUnauthorizedHandler, type User } from './api';
import { Loading } from './components';
import { Navigate, Outlet, useLocation } from 'react-router-dom';

const Context = createContext<{
  user: User | null;
  loading: boolean;
  explicitLogout: boolean;
  logoutNotice: string | null;
  login: (identity: string, password: string) => Promise<void>;
  logout: (notice?: string) => Promise<void>;
} | null>(null);
export function AuthProvider({ children }: { children: ReactNode }) {
  const client = useQueryClient();
  const explicitLogout = useRef(false);
  const logoutNotice = useRef<string | null>(null);
  const me = useQuery({ queryKey: ['me'], queryFn: getMe, retry: false, staleTime: 60000 });
  useEffect(() => {
    setUnauthorizedHandler(() => {
      explicitLogout.current = false;
      logoutNotice.current = null;
      client.removeQueries({ predicate: (q) => q.queryKey[0] !== 'me' });
      client.setQueryData(['me'], null);
    });
    return () => setUnauthorizedHandler(null);
  }, [client]);
  async function login(identity: string, password: string) {
    const user = await api<User>('/auth/login', 'POST', { identity, password }, false);
    explicitLogout.current = false;
    logoutNotice.current = null;
    client.removeQueries({ predicate: (q) => q.queryKey[0] !== 'me' });
    client.setQueryData(['me'], user);
  }
  async function logout(notice?: string) {
    await api('/auth/logout', 'POST', {});
    explicitLogout.current = true;
    logoutNotice.current = notice ?? null;
    client.removeQueries({ predicate: (q) => q.queryKey[0] !== 'me' });
    client.setQueryData(['me'], null);
  }
  return (
    <Context.Provider
      value={{
        user: me.data ?? null,
        loading: me.isLoading,
        explicitLogout: explicitLogout.current,
        logoutNotice: logoutNotice.current,
        login,
        logout,
      }}
    >
      {children}
    </Context.Provider>
  );
}
export function useAuth() {
  const c = useContext(Context);
  if (!c) throw new Error('Auth provider missing');
  return c;
}
export function Protected() {
  const { user, loading, explicitLogout, logoutNotice } = useAuth();
  const loc = useLocation();
  if (loading) return <Loading />;
  return user ? (
    <Outlet />
  ) : (
    <Navigate
      to="/login"
      replace
      state={
        explicitLogout
          ? logoutNotice
            ? { notice: logoutNotice }
            : undefined
          : { from: loc.pathname }
      }
    />
  );
}
