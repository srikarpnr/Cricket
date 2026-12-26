import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bucketOf, isOpen, pointsFor } from '../server/predictions.js';

test('bucket edges: 0-5, 6-10, 11+', () => {
  assert.equal(bucketOf(0), '0-5');
  assert.equal(bucketOf(5), '0-5');
  assert.equal(bucketOf(6), '6-10');
  assert.equal(bucketOf(10), '6-10');
  assert.equal(bucketOf(11), '11+');
  assert.equal(bucketOf(36), '11+');
});

test('10 points for the right bucket, 3 for the next one, 0 otherwise', () => {
  assert.equal(pointsFor('6-10', '6-10'), 10);
  assert.equal(pointsFor('0-5', '6-10'), 3);
  assert.equal(pointsFor('11+', '6-10'), 3);
  assert.equal(pointsFor('6-10', '0-5'), 3);
  assert.equal(pointsFor('11+', '0-5'), 0);
  assert.equal(pointsFor('0-5', '11+'), 0);
});

test('an over is open only until it starts', () => {
  const next = { game: 1, innings: 1, over: 4 };
  assert.equal(isOpen({ innings: 1, over: 4 }, next, 10), true);
  assert.equal(isOpen({ innings: 1, over: 7 }, next, 10), true);
  assert.equal(isOpen({ innings: 2, over: 0 }, next, 10), true);
  assert.equal(isOpen({ innings: 1, over: 3 }, next, 10), false, 'already started');
  assert.equal(isOpen({ innings: 1, over: 10 }, next, 10), false, 'beyond the last over');
  assert.equal(isOpen({ innings: 3, over: 0 }, next, 10), false, 'no third innings');
  assert.equal(isOpen({ innings: 1, over: 0 }, { game: 1, innings: 2, over: 0 }, 10), false, 'first innings is over');
});
