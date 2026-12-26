import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLimiter } from '../server/limiter.js';

test('allows the limit within the window, then blocks with a retry time', () => {
  let now = 1_000;
  const limiter = createLimiter({ limit: 5, windowMs: 10_000, now: () => now });
  for (let i = 0; i < 5; i += 1) assert.equal(limiter.hit('u1').ok, true);
  const sixth = limiter.hit('u1');
  assert.equal(sixth.ok, false);
  assert.equal(sixth.retryAfterMs, 10_000);
  assert.equal(limiter.hit('u2').ok, true, 'keys are independent');
});

test('frees up as old hits leave the sliding window', () => {
  let now = 0;
  const limiter = createLimiter({ limit: 2, windowMs: 10_000, now: () => now });
  limiter.hit('k');
  now = 4_000;
  limiter.hit('k');
  now = 9_999;
  assert.equal(limiter.hit('k').ok, false);
  now = 10_001;
  assert.equal(limiter.hit('k').ok, true);
});

test('a blocked hit is not counted, and check does not record', () => {
  let now = 0;
  const limiter = createLimiter({ limit: 1, windowMs: 1_000, now: () => now });
  assert.equal(limiter.check('k').ok, true);
  assert.equal(limiter.check('k').ok, true);
  limiter.hit('k');
  assert.equal(limiter.check('k').ok, false);
  limiter.hit('k');
  now = 1_001;
  assert.equal(limiter.check('k').ok, true);
});

test('release gives back the most recent hit', () => {
  const limiter = createLimiter({ limit: 1, windowMs: 1_000, now: () => 0 });
  limiter.hit('k');
  assert.equal(limiter.check('k').ok, false);
  limiter.release('k');
  assert.equal(limiter.check('k').ok, true);
});

test('a full limiter never forgets a live counter: new keys are refused instead', () => {
  let now = 0;
  const limiter = createLimiter({ limit: 1, windowMs: 60_000, maxKeys: 2, now: () => now });
  limiter.hit('victim');
  limiter.hit('flood-1');
  assert.equal(limiter.hit('flood-2').ok, false, 'no room: the new key is refused');
  assert.equal(limiter.check('victim').ok, false, 'the victim is still locked');
  now = 60_001;
  assert.equal(limiter.hit('flood-2').ok, true, 'expired counters make room again');
});
