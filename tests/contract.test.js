import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { Prediction, User } from '../server/db.js';
import { scoreOver } from '../server/predictions.js';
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

async function openOver() {
  for (;;) {
    const { body } = await api(app.base, 'GET', '/api/matches');
    const { nextOver, overs } = body.matches.find((m) => m.id === 'demo');
    if (nextOver.over + 2 < overs) return { innings: nextOver.innings, over: nextOver.over + 2 };
    if (nextOver.innings === 1) return { innings: 2, over: 2 };
    await sleep(200);
  }
}

describe('predictions', () => {
  test('a fan can predict an over that has not started: 201', async () => {
    const fan = await signupFan(app.base);
    const target = await openOver();
    const res = await api(app.base, 'POST', '/api/matches/demo/predictions', { token: fan.token, body: { ...target, bucket: '6-10' } });
    assert.equal(res.status, 201);
    assert.equal(res.body.prediction.bucket, '6-10');
    assert.equal(res.body.prediction.status, 'pending');
  });

  test('two predictions for the same over sent at once: exactly one wins', async () => {
    const fan = await signupFan(app.base);
    const target = await openOver();
    const send = (bucket) => api(app.base, 'POST', '/api/matches/demo/predictions', { token: fan.token, body: { ...target, bucket } });
    const statuses = (await Promise.all([send('0-5'), send('11+')])).map((r) => r.status).sort();
    assert.deepEqual(statuses, [201, 409]);
  });

  test('an over that has started is locked: 409', async () => {
    const fan = await signupFan(app.base);
    const last = (await api(app.base, 'GET', '/api/matches/demo/balls?since=0')).body.balls.at(-1);
    const res = await api(app.base, 'POST', '/api/matches/demo/predictions', { token: fan.token, body: { innings: last.innings, over: last.over, bucket: '0-5' } });
    assert.equal(res.status, 409);
    assert.equal(res.body.code, 'OVER_LOCKED');
  });

  test('bad input is 400 and no token is 401', async () => {
    const fan = await signupFan(app.base);
    const target = await openOver();
    const post = (body, token = fan.token) => api(app.base, 'POST', '/api/matches/demo/predictions', { token, body });
    assert.equal((await post({ ...target, bucket: '7-9' })).status, 400);
    assert.equal((await post({ ...target, over: 99, bucket: '0-5' })).status, 400);
    assert.equal((await post({ innings: 'one', over: target.over, bucket: '0-5' })).status, 400);
    assert.equal((await post({ ...target, bucket: '0-5' }, null)).status, 401);
  });

  test('after the over is bowled the prediction is scored and the fan shows on the leaderboard', async () => {
    const fan = await signupFan(app.base, 'Scorer');
    const target = await openOver();
    assert.equal((await api(app.base, 'POST', '/api/matches/demo/predictions', { token: fan.token, body: { ...target, bucket: '6-10' } })).status, 201);
    let mine;
    for (let i = 0; i < 150; i += 1) {
      mine = (await api(app.base, 'GET', '/api/matches/demo/predictions/me', { token: fan.token })).body.predictions[0];
      if (mine.status !== 'pending') break;
      await sleep(100);
    }
    assert.ok(['scored', 'void'].includes(mine.status), `still ${mine.status}`);
    if (mine.status === 'void') return; // innings ended before the over; covered by the unit rules
    assert.ok([0, 3, 10].includes(mine.points));
    assert.ok(Number.isInteger(mine.actualRuns));
    const board = (await api(app.base, 'GET', '/api/matches/demo/leaderboard')).body.leaderboard;
    const row = board.find((r) => r.userId === fan.user.id);
    assert.ok(row, 'fan missing from leaderboard');
    assert.equal(row.points, mine.points);
    assert.equal(row.predictions, 1);
  });

  test('a prediction stored after the over began is voided at scoring', async () => {
    const fan = await signupFan(app.base, 'Late');
    const ball = (await api(app.base, 'GET', '/api/matches/demo/balls?since=0')).body.balls.find((b) => b.endOfOver && !b.endOfInnings);
    await Prediction.create({ matchId: 'demo', game: ball.game, innings: ball.innings, over: ball.over, bucket: '0-5', userId: fan.user.id, userName: 'Late', createdAt: new Date() });
    await scoreOver({ publish() {} }, { ...ball, ts: new Date(ball.ts) });
    const stored = await Prediction.findOne({ userId: fan.user.id }).lean();
    assert.equal(stored.status, 'void');
  });

  test('GET /leaderboard is public and ranked by points', async () => {
    const res = await api(app.base, 'GET', '/api/matches/demo/leaderboard');
    assert.equal(res.status, 200);
    const points = res.body.leaderboard.map((r) => r.points);
    assert.deepEqual(points, [...points].sort((a, b) => b - a));
  });
});

describe('chat', () => {
  test('a clean message is stored and broadcast to the match', async () => {
    const fan = await signupFan(app.base, 'Chatty');
    const sock = openSocket(`${app.wsBase}/ws?matchId=demo`);
    await sock.opened;
    const res = await api(app.base, 'POST', '/api/matches/demo/chat', { token: fan.token, body: { text: 'What a shot!' } });
    assert.equal(res.status, 201);
    assert.equal(res.body.message.text, 'What a shot!');
    const msgs = await sock.waitFor((m) => m.some((x) => x.type === 'chat'));
    sock.ws.close();
    assert.equal(msgs.find((x) => x.type === 'chat').message.userName, fan.user.name);
    const history = await api(app.base, 'GET', '/api/matches/demo/chat');
    assert.ok(history.body.messages.some((m) => m.text === 'What a shot!'));
  });

  test('abuse is blocked with 422 and never shown', async () => {
    const fan = await signupFan(app.base, 'Rude');
    const res = await api(app.base, 'POST', '/api/matches/demo/chat', { token: fan.token, body: { text: 'umpire is a chutiya' } });
    assert.equal(res.status, 422);
    const history = await api(app.base, 'GET', '/api/matches/demo/chat');
    assert.ok(!history.body.messages.some((m) => m.text.includes('chutiya')));
  });

  test('six messages sent at once: five go through, the sixth is 429', async () => {
    const fan = await signupFan(app.base, 'Spammer');
    const send = (i) => api(app.base, 'POST', '/api/matches/demo/chat', { token: fan.token, body: { text: `message ${i}` } });
    const statuses = (await Promise.all([1, 2, 3, 4, 5, 6].map(send))).map((r) => r.status).sort();
    assert.deepEqual(statuses, [201, 201, 201, 201, 201, 429]);
  });

  test('chat needs a token and a non-empty message', async () => {
    assert.equal((await api(app.base, 'POST', '/api/matches/demo/chat', { body: { text: 'hi' } })).status, 401);
    const fan = await signupFan(app.base);
    assert.equal((await api(app.base, 'POST', '/api/matches/demo/chat', { token: fan.token, body: { text: '   ' } })).status, 400);
    assert.equal((await api(app.base, 'POST', '/api/matches/demo/chat', { token: fan.token, body: { text: 'x'.repeat(281) } })).status, 400);
  });
});

describe('commentary', () => {
  test('every ball gets a commentary line that never blocks the ball itself', async () => {
    const sock = openSocket(`${app.wsBase}/ws?matchId=demo`);
    const msgs = await sock.waitFor((m) => m.filter((x) => x.type === 'commentary').length >= 3);
    sock.ws.close();
    const line = msgs.find((x) => x.type === 'commentary');
    assert.ok(line.text.length > 5);
    assert.equal(line.seq, undefined);
    assert.ok(Number.isInteger(line.ballSeq));
    const ballIdx = msgs.findIndex((x) => x.type === 'ball' && x.seq === line.ballSeq);
    const lineIdx = msgs.indexOf(line);
    if (ballIdx !== -1) assert.ok(ballIdx < lineIdx, 'the ball must arrive before its commentary');
    const stored = (await api(app.base, 'GET', `/api/matches/demo/balls?since=${line.ballSeq - 1}&limit=1`)).body.balls[0];
    assert.equal(stored.commentary, line.text);
  });
});

describe('abuse limits', () => {
  test('parallel wrong passwords cannot slip past the lockout', async () => {
    const fan = await signupFan(app.base, 'Parallel');
    const tries = await Promise.all(Array.from({ length: 15 }, (_, i) => api(app.base, 'POST', '/api/auth/login', { body: { email: fan.user.email, password: `nope-${i}` } })));
    assert.ok(tries.filter((r) => r.status === 401).length <= 10);
    assert.ok(tries.some((r) => r.status === 429));
  });

  test('a successful login does not use up the failure allowance', async () => {
    const fan = await signupFan(app.base, 'Regular');
    for (let i = 0; i < 12; i += 1) {
      assert.equal((await api(app.base, 'POST', '/api/auth/login', { body: { email: fan.user.email, password: 'password-123' } })).status, 200);
    }
  });

  test('X-Forwarded-For is ignored unless TRUST_PROXY is set', async () => {
    const fan = await signupFan(app.base, 'Spoofer');
    for (let i = 0; i < 10; i += 1) {
      const forged = { 'X-Forwarded-For': `10.0.0.${i}` };
      await fetch(`${app.base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...forged }, body: JSON.stringify({ email: fan.user.email, password: 'bad' }) });
    }
    const res = await api(app.base, 'POST', '/api/auth/login', { body: { email: fan.user.email, password: 'password-123' } });
    assert.equal(res.status, 429);
  });

  test('a websocket replay from far back is capped and says so', async () => {
    await waitForBalls(60);
    const lastSeq = (await api(app.base, 'GET', '/api/matches')).body.matches[0].lastSeq;
    const sock = openSocket(`${app.wsBase}/ws?matchId=demo&since=0`);
    const msgs = await sock.waitFor((m) => ballsOf(m).length >= 5);
    sock.ws.close();
    assert.equal(msgs[0].type, 'replay-truncated');
    assert.equal(msgs[0].requestedSince, 0);
    assert.ok(msgs[0].since >= lastSeq - 50);
    assert.equal(ballsOf(msgs)[0].seq, msgs[0].since + 1);
  });
});

describe('ask the match and summaries', () => {
  test('POST /ask returns an answer, even with the AI switched off', async () => {
    const res = await api(app.base, 'POST', '/api/matches/demo/ask', { body: { question: 'who is the top scorer?' } });
    assert.equal(res.status, 200);
    assert.equal(typeof res.body.answer, 'string');
    assert.ok(res.body.answer.length > 0);
  });

  test('POST /ask rejects an empty or huge question', async () => {
    assert.equal((await api(app.base, 'POST', '/api/matches/demo/ask', { body: { question: '' } })).status, 400);
    assert.equal((await api(app.base, 'POST', '/api/matches/demo/ask', { body: { question: 'x'.repeat(301) } })).status, 400);
  });

  test('when an innings ends a summary with 3 highlights is stored and served', async () => {
    let summaries = [];
    for (let i = 0; i < 300 && !summaries.length; i += 1) {
      summaries = (await api(app.base, 'GET', '/api/matches/demo/summaries')).body.summaries;
      if (!summaries.length) await sleep(100);
    }
    assert.ok(summaries.length, 'no innings summary appeared');
    assert.equal(summaries[0].highlights.length, 3);
    assert.ok(summaries[0].summary.length > 10);
  });
});

describe('push subscriptions', () => {
  test('the public VAPID key is served when push is configured', async () => {
    const res = await api(app.base, 'GET', '/api/push/key');
    assert.equal(res.status, 200);
    assert.equal(res.body.publicKey, process.env.VAPID_PUBLIC_KEY);
  });

  test('a subscription pointing anywhere but a push service is refused', async () => {
    const body = { matchId: 'demo', subscription: { endpoint: 'https://169.254.169.254/latest', keys: { p256dh: 'x', auth: 'y' } } };
    assert.equal((await api(app.base, 'POST', '/api/push/subscribe', { body })).status, 400);
    assert.equal((await api(app.base, 'POST', '/api/push/subscribe', { body: { matchId: 'demo' } })).status, 400);
  });
});

describe('push subscriptions: unsubscribe', () => {
  test('unsubscribe only accepts a real push endpoint', async () => {
    assert.equal((await api(app.base, 'POST', '/api/push/unsubscribe', { body: { endpoint: 'https://169.254.169.254/x' } })).status, 400);
    assert.equal((await api(app.base, 'POST', '/api/push/unsubscribe', { body: { endpoint: 'https://fcm.googleapis.com/fcm/send/nobody' } })).status, 204);
  });

  test('subscribing to an unknown match is refused', async () => {
    const body = { matchId: 'nope', subscription: { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh: 'x', auth: 'y' } } };
    assert.equal((await api(app.base, 'POST', '/api/push/subscribe', { body })).status, 400);
  });
});

describe('login flood from one address', () => {
  test('one address cannot spray wrong passwords across many emails', async () => {
    let blockedAt = null;
    for (let i = 0; i < 60 && blockedAt === null; i += 1) {
      const res = await api(app.base, 'POST', '/api/auth/login', { body: { email: `spray-${i}@test.dev`, password: 'wrong-password' } });
      if (res.status === 429) blockedAt = i;
    }
    assert.ok(blockedAt !== null && blockedAt <= 50, `never blocked (blockedAt=${blockedAt})`);
    const fresh = await api(app.base, 'POST', '/api/auth/login', { body: { email: 'another-target@test.dev', password: 'guess' } });
    assert.equal(fresh.status, 429);
  });
});
