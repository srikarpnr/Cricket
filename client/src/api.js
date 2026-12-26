const TOKEN_KEY = 'krikbuzz.token';
const USER_KEY = 'krikbuzz.user';

// Storage can throw in private mode or when site data is blocked; the app then just stays signed out.
export function loadSession() {
  try {
    const token = localStorage.getItem(TOKEN_KEY);
    const user = JSON.parse(localStorage.getItem(USER_KEY) ?? 'null');
    return token && user ? { token, user } : null;
  } catch {
    return null;
  }
}

export function saveSession(session) {
  try {
    if (session) {
      localStorage.setItem(TOKEN_KEY, session.token);
      localStorage.setItem(USER_KEY, JSON.stringify(session.user));
    } else {
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(USER_KEY);
    }
  } catch {
    // Storage blocked: the session lives only in memory for this tab.
  }
}

export class ApiError extends Error {
  constructor(status, body) {
    super(body?.error ?? (status ? `Request failed (${status})` : 'No connection. Check your network and try again.'));
    this.status = status;
    this.body = body;
  }
}

export async function api(path, { method = 'GET', body, token = loadSession()?.token } = {}) {
  let res;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, null);
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, data);
  return data;
}
