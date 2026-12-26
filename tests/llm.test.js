import { test } from 'node:test';
import assert from 'node:assert/strict';
import { takeBudget } from '../server/llm.js';

test('one daily cap for all AI calls, with a share kept back for moderation', () => {
  process.env.LLM_DAILY_CAP = '10';
  for (let i = 0; i < 8; i += 1) assert.equal(takeBudget('ask'), true);
  assert.equal(takeBudget('ask'), false, 'non-moderation calls stop at 80% of the cap');
  assert.equal(takeBudget('commentary'), false);
  assert.equal(takeBudget('moderation'), true);
  assert.equal(takeBudget('moderation'), true);
  assert.equal(takeBudget('moderation'), false, 'the total never passes the cap');
  delete process.env.LLM_DAILY_CAP;
});

test('every AI call must say what it is for', () => {
  assert.throws(() => takeBudget(undefined), /purpose/);
});
