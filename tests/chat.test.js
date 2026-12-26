import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blockedWord, moderate, verdictFrom } from '../server/chat.js';
import { templateLine } from '../server/commentary.js';
import { ungroundedNumbers } from '../server/grounding.js';
import { newGame } from '../server/cricket.js';
import { deliver } from '../server/simulator.js';
import { demoMatch } from '../server/teams.js';

test('the word list blocks English and Hindi abuse in any case', () => {
  for (const text of ['you are a chutiya', 'BEHENCHOD umpire', 'what a fucking idiot', 'teri maa ki', 'Madarchod']) {
    assert.ok(blockedWord(text), `missed: ${text}`);
  }
});

test('the word list leaves normal cricket talk alone', () => {
  for (const text of ['What a shot!', 'Scunthorpe fan here', 'classy cover drive', 'assessment of the pitch', 'Bumrah has a great action', 'Kohli for captain']) {
    assert.equal(blockedWord(text), null, `false alarm: ${text}`);
  }
});

test('every template commentary line is non-empty and states no number outside the ball', () => {
  const state = newGame(demoMatch(10), 1);
  for (const outcome of ['0', '1', '2', '3', '4', '6', 'W', 'wd', 'nb', 'lb', 'b']) {
    for (let seq = 1; seq <= 4; seq += 1) {
      if (state.complete) return;
      const ball = { seq, ...deliver(state, Math.random, outcome) };
      const line = templateLine(ball);
      assert.ok(line.length > 5, `empty line for ${outcome}`);
      assert.deepEqual(ungroundedNumbers(line, ball), [], `ungrounded number in: ${line}`);
    }
  }
});

test('the word list sees through accents, hidden characters, leet and stretched letters', () => {
  for (const text of ['FUUUCK off', 'ch​utiya', 'mådarchod', '5hit umpire', 'b!tch', 'g@ndu']) {
    assert.ok(blockedWord(text), `missed: ${JSON.stringify(text)}`);
  }
});

test('the AI must explicitly allow a message; anything else blocks it', () => {
  assert.equal(verdictFrom({ allowed: true, reason: 'fine' }).allowed, true);
  assert.equal(verdictFrom({ allowed: 'yes' }).allowed, false);
  assert.equal(verdictFrom({}).allowed, false);
  assert.equal(verdictFrom({ allowed: false, reason: 'abuse' }).reason, 'abuse');
});

test('an exhausted moderation budget closes chat instead of letting messages through unchecked', async () => {
  process.env.OPENROUTER_API_KEY = 'test-key';
  process.env.LLM_DAILY_CAP = '0';
  try {
    const verdict = await moderate('lovely cover drive');
    assert.equal(verdict.allowed, false);
    assert.equal(verdict.unavailable, true);
  } finally {
    delete process.env.OPENROUTER_API_KEY;
    delete process.env.LLM_DAILY_CAP;
  }
});
