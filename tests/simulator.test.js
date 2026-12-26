import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { newGame } from '../server/cricket.js';
import { deliver } from '../server/simulator.js';
import { demoMatch } from '../server/teams.js';

// Seeded generator so a failing run can be reproduced exactly.
function mulberry32(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('deliver', () => {
  test('3000 random deliveries follow the laws of the game', () => {
    const match = demoMatch(10);
    const rng = mulberry32(42);
    let state = newGame(match, 1);
    let games = 0;
    const bowlerOfOver = new Map();
    for (let i = 0; i < 3000; i += 1) {
      if (state.complete) {
        games += 1;
        state = newGame(match, state.game + 1);
      }
      const ball = deliver(state, rng);
      assert.ok(ball.ball >= 1 && ball.ball <= 6, `ball number ${ball.ball} out of range`);
      assert.equal(ball.label, `${ball.over}.${ball.ball}`);
      assert.ok(ball.over < 10);
      assert.notEqual(ball.striker, ball.nonStriker);
      const key = `${state.game}:${ball.innings}`;
      const prev = bowlerOfOver.get(`${key}:${ball.over - 1}`);
      if (prev) assert.notEqual(ball.bowler, prev, 'same bowler bowled two overs in a row');
      bowlerOfOver.set(`${key}:${ball.over}`, ball.bowler);
      if (ball.endOfInnings) {
        const inn = state.innings[ball.innings - 1];
        const chased = inn.number === 2 && inn.runs >= inn.target;
        assert.ok(inn.wickets === 10 || inn.legalBalls === 60 || chased, 'innings ended without a reason');
      }
      if (ball.endOfGame) assert.match(ball.result, /won by|tied/);
    }
    assert.ok(games >= 5, `only ${games} games finished`);
  });

  test('the sixth legal ball of an over is flagged as the end of the over', () => {
    const state = newGame(demoMatch(10), 1);
    const balls = Array.from({ length: 6 }, () => deliver(state, Math.random, '0'));
    assert.deepEqual(balls.map((b) => b.endOfOver), [false, false, false, false, false, true]);
    assert.equal(balls[5].label, '0.6');
  });

  test('forced outcomes produce the requested delivery', () => {
    const state = newGame(demoMatch(10), 1);
    assert.equal(deliver(state, Math.random, '6').runs, 6);
    const wide = deliver(state, Math.random, 'wd');
    assert.equal(wide.extraType, 'wide');
    assert.equal(wide.legal, false);
    const wicket = deliver(state, Math.random, 'W');
    assert.ok(wicket.wicket);
    assert.equal(wicket.score.wickets, 1);
  });

  test('each ball carries the score and crease after it', () => {
    const state = newGame(demoMatch(10), 1);
    const ball = deliver(state, Math.random, '4');
    assert.deepEqual(
      { runs: ball.score.runs, wickets: ball.score.wickets, overs: ball.score.overs, runRate: ball.score.runRate },
      { runs: 4, wickets: 0, overs: '0.1', runRate: 24 },
    );
    assert.equal(ball.crease.striker.runs, 4);
    assert.equal(ball.crease.bowler.runs, 4);
  });
});
