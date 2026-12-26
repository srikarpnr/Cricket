import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, loadSession, saveSession } from './api.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [session, setSession] = useState(loadSession);

  const update = useCallback((next) => {
    saveSession(next);
    setSession(next);
  }, []);

  // Once on load: a stored token may have expired or the account may have changed role.
  useEffect(() => {
    if (!session) return;
    api('/auth/me', { token: session.token })
      .then(({ user }) => update({ token: session.token, user }))
      .catch((err) => { if (err.status === 401) update(null); });
  }, []);

  const value = useMemo(() => ({
    user: session?.user ?? null,
    async login(email, password) {
      update(await api('/auth/login', { method: 'POST', body: { email, password }, token: null }));
    },
    async signup(name, email, password) {
      update(await api('/auth/signup', { method: 'POST', body: { name, email, password }, token: null }));
    },
    logout: () => update(null),
  }), [session, update]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
