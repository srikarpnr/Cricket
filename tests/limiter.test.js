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

test('a full limiter makes room by dropping keys still under their limit, never a lockout', () => {
  let now = 0;
  const limiter = createLimiter({ limit: 2, windowMs: 60_000, maxKeys: 3, now: () => now });
  limiter.hit('victim');
  limiter.hit('victim');
  limiter.hit('flood-1');
  limiter.hit('flood-2');
  assert.equal(limiter.hit('newcomer').ok, true, 'a new key still gets in');
  assert.equal(limiter.check('victim').ok, false, 'the locked key is kept');
  assert.equal(limiter.check('flood-1').ok, true, 'the oldest under-limit key made room');
});

test('a limiter full of lockouts refuses newcomers', () => {
  const limiter = createLimiter({ limit: 1, windowMs: 60_000, maxKeys: 2, now: () => 0 });
  limiter.hit('a');
  limiter.hit('b');
  assert.equal(limiter.hit('c').ok, false);
  assert.equal(limiter.check('a').ok, false);
});
