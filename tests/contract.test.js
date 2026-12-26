import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { api, startTestServer } from './helpers.js';

let app;
before(async () => { app = await startTestServer(); });
after(async () => {
  await app?.close();
  await mongoose.disconnect();
});

describe('health and auth', () => {
  test('GET /api/health returns ok', async () => {
    const res = await api(app.base, 'GET', '/api/health');
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { status: 'ok' });
  });

  test('signup returns a token and a fan user', async () => {
    const res = await api(app.base, 'POST', '/api/auth/signup', { body: { email: 'Riya@Test.dev', password: 'password-123', name: 'Riya' } });
    assert.equal(res.status, 201);
    assert.ok(res.body.token);
    assert.equal(res.body.user.email, 'riya@test.dev');
    assert.equal(res.body.user.name, 'Riya');
    assert.equal(res.body.user.role, 'fan');
    assert.equal(res.body.user.passwordHash, undefined);
  });

  test('signup cannot choose the admin role', async () => {
    const res = await api(app.base, 'POST', '/api/auth/signup', { body: { email: 'sneaky@test.dev', password: 'password-123', name: 'Sneaky', role: 'admin' } });
    assert.equal(res.status, 201);
    assert.equal(res.body.user.role, 'fan');
  });

  test('signup with a used email is 409', async () => {
    const res = await api(app.base, 'POST', '/api/auth/signup', { body: { email: 'riya@test.dev', password: 'password-123', name: 'Riya again' } });
    assert.equal(res.status, 409);
  });

  test('signup with a short password or bad email is 400', async () => {
    assert.equal((await api(app.base, 'POST', '/api/auth/signup', { body: { email: 'a@test.dev', password: 'short', name: 'A' } })).status, 400);
    assert.equal((await api(app.base, 'POST', '/api/auth/signup', { body: { email: 'not-an-email', password: 'password-123', name: 'A' } })).status, 400);
    assert.equal((await api(app.base, 'POST', '/api/auth/signup', { body: { email: 'b@test.dev', password: 'password-123', name: '' } })).status, 400);
  });

  test('login with the right password returns a token, wrong password is 401', async () => {
    const ok = await api(app.base, 'POST', '/api/auth/login', { body: { email: 'riya@test.dev', password: 'password-123' } });
    assert.equal(ok.status, 200);
    assert.ok(ok.body.token);
    assert.equal(ok.body.user.role, 'fan');
    const bad = await api(app.base, 'POST', '/api/auth/login', { body: { email: 'riya@test.dev', password: 'wrong-password' } });
    assert.equal(bad.status, 401);
  });

  test('the seeded admin can log in with the admin role', async () => {
    const res = await api(app.base, 'POST', '/api/auth/login', { body: { email: 'admin@test.dev', password: 'admin-pass-123' } });
    assert.equal(res.status, 200);
    assert.equal(res.body.user.role, 'admin');
  });

  test('GET /api/auth/me needs a valid bearer token', async () => {
    assert.equal((await api(app.base, 'GET', '/api/auth/me')).status, 401);
    assert.equal((await api(app.base, 'GET', '/api/auth/me', { token: 'forged.token.value' })).status, 401);
    const login = await api(app.base, 'POST', '/api/auth/login', { body: { email: 'riya@test.dev', password: 'password-123' } });
    const me = await api(app.base, 'GET', '/api/auth/me', { token: login.body.token });
    assert.equal(me.status, 200);
    assert.equal(me.body.user.email, 'riya@test.dev');
  });
});
