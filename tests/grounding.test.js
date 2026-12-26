import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ungroundedNumbers } from '../server/grounding.js';

const facts = { score: '78/4', overs: '9.3', runRate: 8.21, topScorer: { name: 'Arjun Rao', runs: 41 } };

test('a number that is not in the facts is flagged', () => {
  assert.deepEqual(ungroundedNumbers('Arjun Rao has 99 runs', facts), ['99']);
});

test('numbers taken from the facts pass, in any written form', () => {
  assert.deepEqual(ungroundedNumbers('They are 78/4 after 9.3 overs, Arjun Rao on 41.', facts), []);
  assert.deepEqual(ungroundedNumbers('Run rate 8.210', facts), []);
});

test('trailing zeros are normalised: 7.50 matches 7.5', () => {
  assert.deepEqual(ungroundedNumbers('needs 7.50 an over', { requiredRate: 7.5 }), []);
});

test('spelled-out numbers are checked too', () => {
  assert.deepEqual(ungroundedNumbers('his third six of the night', { runs: 6 }), ['3']);
  assert.deepEqual(ungroundedNumbers('FOUR! Driven hard', { runs: 4 }), []);
  assert.deepEqual(ungroundedNumbers('a fifty for Arjun', facts), ['50']);
});

test('decimals are not split: 9.3 overs does not ground 3 wickets', () => {
  assert.deepEqual(ungroundedNumbers('3 wickets down', { overs: '9.3' }), ['3']);
  assert.deepEqual(ungroundedNumbers('after 9.3 overs', { overs: '9.3' }), []);
});

test('over and ball come from explicit fields', () => {
  assert.deepEqual(ungroundedNumbers('first ball of the fourth over... no, over 3', { label: '3.1', over: 3, ball: 1 }), ['4']);
});

test('more number words are understood: dozen, teens, tens', () => {
  assert.deepEqual(ungroundedNumbers('a dozen runs, then fifteen more and sixty in all', { runs: 12 }), ['15', '60']);
});

test('the question itself can be a source', () => {
  assert.deepEqual(ungroundedNumbers('Over 7 went for 12', facts, 'what happened in over 7?'), ['12']);
});
