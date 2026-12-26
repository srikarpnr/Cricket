import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { User } from '../server/db.js';
import { api, ballsOf, loginAdmin, openSocket, signupFan, startTestServer } from './helpers.js';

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

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const consecutive = (seqs) => seqs.every((s, i) => i === 0 || s === seqs[i - 1] + 1);

async function waitForBalls(minCount) {
  for (;;) {
    const res = await api(app.base, 'GET', '/api/matches/demo/balls?since=0');
    if (res.body.balls.length >= minCount) return res.body.balls;
    await sleep(100);
  }
}

describe('matches and balls', () => {
  test('GET /api/matches lists the live demo match with the next over to predict', async () => {
    await waitForBalls(1);
    const res = await api(app.base, 'GET', '/api/matches');
    assert.equal(res.status, 200);
    const demo = res.body.matches.find((m) => m.id === 'demo');
    assert.ok(demo);
    assert.equal(demo.status, 'live');
    assert.equal(demo.teams.length, 2);
    assert.ok(Number.isInteger(demo.lastSeq) && demo.lastSeq >= 1);
    assert.ok(Number.isInteger(demo.nextOver.innings) && Number.isInteger(demo.nextOver.over));
  });

  test('GET /balls?since=N returns every later ball in order, with no gaps', async () => {
    await waitForBalls(6);
    const res = await api(app.base, 'GET', '/api/matches/demo/balls?since=2');
    assert.equal(res.status, 200);
    const seqs = res.body.balls.map((b) => b.seq);
    assert.equal(seqs[0], 3);
    assert.ok(consecutive(seqs));
    const ball = res.body.balls[0];
    assert.equal(ball.type, 'ball');
    for (const key of ['innings', 'over', 'ball', 'striker', 'bowler', 'runs', 'legal', 'score', 'ts']) assert.ok(key in ball, `missing ${key}`);
  });

  test('GET /balls rejects a bad since and an unknown match', async () => {
    assert.equal((await api(app.base, 'GET', '/api/matches/demo/balls?since=-1')).status, 400);
    assert.equal((await api(app.base, 'GET', '/api/matches/demo/balls?since=abc')).status, 400);
    assert.equal((await api(app.base, 'GET', '/api/matches/nope/balls?since=0')).status, 404);
  });

  test('GET /api/matches/demo returns the scorecard of the current game', async () => {
    const res = await api(app.base, 'GET', '/api/matches/demo');
    assert.equal(res.status, 200);
    assert.ok(res.body.scorecard.innings[0].battingTeam);
    assert.ok(Array.isArray(res.body.recent));
  });
});

describe('websocket', () => {
  test('since=N replays every missed ball in order, then live balls follow without gaps', async () => {
    await waitForBalls(5);
    const sock = openSocket(`${app.wsBase}/ws?matchId=demo&since=1`);
    const msgs = await sock.waitFor((m) => ballsOf(m).length >= 12);
    sock.ws.close();
    const seqs = ballsOf(msgs).map((b) => b.seq);
    assert.equal(seqs[0], 2);
    assert.ok(consecutive(seqs), `gap or repeat in ${seqs}`);
  });

  test('a reconnecting fan gets the balls missed while offline, then live ones', async () => {
    const first = openSocket(`${app.wsBase}/ws?matchId=demo`);
    await first.waitFor((m) => ballsOf(m).length >= 2);
    first.ws.close();
    const lastSeen = ballsOf(first.messages).at(-1).seq;
    await sleep(1000);
    const again = openSocket(`${app.wsBase}/ws?matchId=demo&since=${lastSeen}`);
    const msgs = await again.waitFor((m) => ballsOf(m).length >= 12);
    again.ws.close();
    const seqs = ballsOf(msgs).map((b) => b.seq);
    assert.equal(seqs[0], lastSeen + 1);
    assert.ok(consecutive(seqs), `gap or repeat in ${seqs}`);
  });

  test('without since the hub says hello with the last seq and then streams live balls', async () => {
    const sock = openSocket(`${app.wsBase}/ws?matchId=demo`);
    const msgs = await sock.waitFor((m) => ballsOf(m).length >= 2);
    sock.ws.close();
    assert.equal(msgs[0].type, 'hello');
    assert.equal(ballsOf(msgs)[0].seq, msgs[0].lastSeq + 1);
  });

  test('only ball messages carry seq', async () => {
    const sock = openSocket(`${app.wsBase}/ws?matchId=demo`);
    const msgs = await sock.waitFor((m) => ballsOf(m).length >= 3);
    sock.ws.close();
    for (const m of msgs) if (m.type !== 'ball') assert.equal(m.seq, undefined);
  });

  test('an unknown match is refused', async () => {
    const sock = openSocket(`${app.wsBase}/ws?matchId=nope`);
    const code = await new Promise((resolve) => sock.ws.on('close', resolve));
    assert.equal(code, 4404);
  });
});

describe('simulate', () => {
  test('simulate is admin only', async () => {
    assert.equal((await api(app.base, 'POST', '/api/matches/demo/simulate', { body: { action: 'ball' } })).status, 401);
    const fan = await signupFan(app.base);
    assert.equal((await api(app.base, 'POST', '/api/matches/demo/simulate', { token: fan.token, body: { action: 'ball' } })).status, 403);
  });

  test('an admin can force a wicket', async () => {
    const token = await loginAdmin(app.base);
    const sock = openSocket(`${app.wsBase}/ws?matchId=demo`);
    await sock.opened;
    const res = await api(app.base, 'POST', '/api/matches/demo/simulate', { token, body: { action: 'ball', outcome: 'W' } });
    assert.equal(res.status, 202);
    await sock.waitFor((m) => ballsOf(m).some((b) => b.wicket));
    sock.ws.close();
  });

  test('simulate rejects an unknown action or outcome', async () => {
    const token = await loginAdmin(app.base);
    assert.equal((await api(app.base, 'POST', '/api/matches/demo/simulate', { token, body: { action: 'explode' } })).status, 400);
    assert.equal((await api(app.base, 'POST', '/api/matches/demo/simulate', { token, body: { action: 'ball', outcome: '7' } })).status, 400);
  });
});

describe('auth hardening', () => {
  test('admin rights are read from the database, so a demoted admin is refused at once', async () => {
    const fan = await signupFan(app.base, 'Promoted');
    await User.updateOne({ _id: fan.user.id }, { role: 'admin' });
    const login = await api(app.base, 'POST', '/api/auth/login', { body: { email: fan.user.email, password: 'password-123' } });
    assert.equal(login.body.user.role, 'admin');
    await User.updateOne({ _id: fan.user.id }, { role: 'fan' });
    const res = await api(app.base, 'POST', '/api/matches/demo/simulate', { token: login.body.token, body: { action: 'ball' } });
    assert.equal(res.status, 403);
  });

  test('ten wrong passwords lock that email from this address for a while', async () => {
    const fan = await signupFan(app.base, 'Target');
    for (let i = 0; i < 10; i += 1) {
      const bad = await api(app.base, 'POST', '/api/auth/login', { body: { email: fan.user.email, password: `wrong-${i}` } });
      assert.equal(bad.status, 401);
    }
    const locked = await api(app.base, 'POST', '/api/auth/login', { body: { email: fan.user.email, password: 'password-123' } });
    assert.equal(locked.status, 429);
  });
});
