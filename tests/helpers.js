import mongoose from 'mongoose';
import WebSocket from 'ws';
import { generateVAPIDKeys } from 'web-push';

// The contract suite runs the real server (API, hub and a fast simulator) against a throwaway database.
export async function startTestServer() {
  const vapid = generateVAPIDKeys();
  Object.assign(process.env, {
    VAPID_PUBLIC_KEY: vapid.publicKey,
    VAPID_PRIVATE_KEY: vapid.privateKey,
    VAPID_SUBJECT: 'mailto:test@example.com',
    MONGODB_URI: process.env.TEST_MONGODB_URI ?? 'mongodb://127.0.0.1:27017/krikbuzz_test',
    JWT_SECRET: 'test-secret',
    ADMIN_EMAIL: 'admin@test.dev',
    ADMIN_PASSWORD: 'admin-pass-123',
    NODE_ENV: 'test',
    SIM_INTERVAL_MS: '150',
    WS_REPLAY_MAX: '50',
    OPENROUTER_API_KEY: '',
  });
  await mongoose.connect(process.env.MONGODB_URI);
  await mongoose.connection.dropDatabase();
  const { start } = await import('../server/app.js');
  const app = await start({ port: 0 });
  const base = `http://127.0.0.1:${app.server.address().port}`;
  return { ...app, base, wsBase: base.replace('http', 'ws') };
}

export async function api(base, method, path, { token, body } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

let userCount = 0;
export async function signupFan(base, name = 'Fan') {
  userCount += 1;
  const email = `fan${userCount}-${Date.now()}@test.dev`;
  const res = await api(base, 'POST', '/api/auth/signup', { body: { email, password: 'password-123', name: `${name} ${userCount}` } });
  return res.body;
}

export async function loginAdmin(base) {
  const res = await api(base, 'POST', '/api/auth/login', { body: { email: 'admin@test.dev', password: 'admin-pass-123' } });
  return res.body.token;
}

// Collects every message from a socket; `waitFor` resolves once the predicate holds over all messages so far.
export function openSocket(url) {
  const ws = new WebSocket(url);
  const messages = [];
  const waiters = [];
  ws.on('message', (data) => {
    messages.push(JSON.parse(data));
    for (const w of [...waiters]) if (w.check()) waiters.splice(waiters.indexOf(w), 1);
  });
  const waitFor = (predicate, timeoutMs = 8000) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timed out; got ${messages.length} messages`)), timeoutMs);
    const check = () => {
      if (!predicate(messages)) return false;
      clearTimeout(timer);
      resolve(messages);
      return true;
    };
    if (!check()) waiters.push({ check });
  });
  const opened = new Promise((resolve, reject) => { ws.once('open', resolve); ws.once('error', reject); });
  return { ws, messages, waitFor, opened };
}

export const ballsOf = (messages) => messages.filter((m) => m.type === 'ball');
