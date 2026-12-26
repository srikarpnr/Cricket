import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { applyBall, newGame, nextOverAfter, oversText, replay, runRate, scorecard } from '../server/cricket.js';

const players = (prefix) => Array.from({ length: 11 }, (_, i) => `${prefix}${i + 1}`);
const match = { overs: 2, teams: [{ name: 'Tigers', short: 'TIG', players: players('T') }, { name: 'Kings', short: 'KIN', players: players('K') }] };

// Fills in who is batting and bowling from the current state, like the simulator does.
function bowl(state, fields = {}) {
  const inn = state.innings.at(-1);
  const extraType = fields.extraType ?? null;
  return applyBall(state, {
    innings: inn.number,
    striker: inn.striker,
    nonStriker: inn.nonStriker,
    bowler: fields.bowler ?? 'B1',
    runs: 0,
    extras: 0,
    legal: extraType !== 'wide' && extraType !== 'noball',
    wicket: null,
    ...fields,
    extraType,
  });
}
const current = (state) => state.innings.at(-1);

describe('overs and run rate', () => {
  test('oversText counts legal balls only', () => {
    assert.equal(oversText(0), '0.0');
    assert.equal(oversText(9), '1.3');
    assert.equal(oversText(12), '2.0');
  });

  test('runRate is runs per six legal balls, 2 decimals', () => {
    assert.equal(runRate(15, 12), 7.5);
    assert.equal(runRate(10, 7), 8.57);
    assert.equal(runRate(5, 0), 0);
  });

  test('a wide is not a legal ball but is charged to the bowler', () => {
    const state = newGame(match, 1);
    bowl(state, { extraType: 'wide', extras: 1 });
    for (let i = 0; i < 6; i += 1) bowl(state);
    const card = scorecard(state);
    assert.equal(card.innings[0].overs, '1.0');
    assert.equal(card.innings[0].runs, 1);
    assert.equal(card.innings[0].extras.wide, 1);
    assert.equal(card.innings[0].bowlers[0].runs, 1);
    assert.equal(card.innings[0].batters[0].balls, 6);
  });

  test('a no-ball is faced by the batter but is not a legal ball; byes are not charged to the bowler', () => {
    const state = newGame(match, 1);
    bowl(state, { extraType: 'noball', extras: 1, runs: 4 });
    bowl(state, { extraType: 'bye', extras: 2 });
    const inn = scorecard(state).innings[0];
    assert.equal(inn.legalBalls, 1);
    assert.equal(inn.runs, 7);
    assert.equal(inn.batters[0].runs, 4);
    assert.equal(inn.batters[0].balls, 2);
    assert.equal(inn.batters[0].fours, 1);
    assert.equal(inn.bowlers[0].runs, 5);
    assert.deepEqual(inn.extras, { wide: 0, noball: 1, bye: 2, legbye: 0, total: 3 });
  });

  test('15 runs in 2 overs is a run rate of 7.5', () => {
    const state = newGame(match, 1);
    const runs = [4, 0, 1, 0, 2, 0, 6, 0, 0, 1, 1, 0];
    for (const r of runs) bowl(state, { runs: r });
    const inn = scorecard(state).innings[0];
    assert.equal(inn.runs, 15);
    assert.equal(inn.runRate, 7.5);
  });
});

describe('strike rotation', () => {
  test('an odd single swaps strike, a two does not', () => {
    const state = newGame(match, 1);
    assert.equal(current(state).striker, 'T1');
    bowl(state, { runs: 1 });
    assert.equal(current(state).striker, 'T2');
    bowl(state, { runs: 2 });
    assert.equal(current(state).striker, 'T2');
  });

  test('the end of an over swaps strike', () => {
    const state = newGame(match, 1);
    for (let i = 0; i < 6; i += 1) bowl(state);
    assert.equal(current(state).striker, 'T2');
    assert.equal(current(state).legalInOver, 0);
  });

  test('a wicket brings the next batter in at the dismissed end', () => {
    const state = newGame(match, 1);
    bowl(state, { wicket: { kind: 'bowled', playerOut: 'T1' } });
    const card = scorecard(state);
    assert.equal(current(state).striker, 'T3');
    assert.equal(card.innings[0].wickets, 1);
    assert.equal(card.innings[0].batters[0].howOut, 'b B1');
    assert.equal(card.innings[0].bowlers[0].wickets, 1);
    assert.deepEqual(card.innings[0].fallOfWickets[0], { wicket: 1, runs: 0, overs: '0.1', player: 'T1' });
  });
});

describe('innings and match end', () => {
  test('all out ends the innings and sets the target', () => {
    const state = newGame(match, 1);
    bowl(state, { runs: 4 });
    for (let i = 0; i < 10; i += 1) bowl(state, { wicket: { kind: 'caught', playerOut: current(state).striker, fielder: 'K5' } });
    assert.equal(state.innings.length, 2);
    assert.equal(state.innings[0].complete, true);
    assert.equal(state.innings[0].wickets, 10);
    assert.equal(state.innings[1].battingTeam, 'Kings');
    assert.equal(state.innings[1].target, 5);
  });

  test('the full quota of overs ends the innings', () => {
    const state = newGame(match, 1);
    for (let i = 0; i < 12; i += 1) bowl(state, { runs: 1 });
    assert.equal(state.innings[0].complete, true);
    assert.equal(state.innings[1].target, 13);
  });

  test('reaching the target ends the chase: won by wickets', () => {
    const state = newGame(match, 1);
    for (let i = 0; i < 12; i += 1) bowl(state);
    bowl(state, { wicket: { kind: 'lbw', playerOut: current(state).striker } });
    bowl(state, { runs: 1 });
    assert.equal(state.complete, true);
    assert.equal(state.result, 'Kings won by 9 wickets');
    assert.equal(scorecard(state).current, null);
  });

  test('a defended total: won by runs', () => {
    const state = newGame(match, 1);
    for (let i = 0; i < 12; i += 1) bowl(state, { runs: 2 });
    for (let i = 0; i < 12; i += 1) bowl(state, { runs: 1 });
    assert.equal(state.result, 'Tigers won by 12 runs');
  });

  test('even-numbered games swap who bats first', () => {
    assert.equal(newGame(match, 2).innings[0].battingTeam, 'Kings');
  });

  test('replay of the same balls gives the same scorecard as applying them one by one', () => {
    const live = newGame(match, 1);
    const balls = [];
    const record = (fields) => {
      const inn = current(live);
      const ball = { innings: inn.number, striker: inn.striker, nonStriker: inn.nonStriker, bowler: 'B1', runs: 0, extras: 0, extraType: null, legal: true, wicket: null, ...fields };
      balls.push(ball);
      applyBall(live, ball);
    };
    record({ runs: 1 });
    record({ runs: 4 });
    record({ extraType: 'wide', extras: 1, legal: false });
    record({ wicket: { kind: 'bowled', playerOut: current(live).striker } });
    assert.deepEqual(scorecard(replay(match, 1, balls)), scorecard(live));
  });
});

describe('nextOverAfter', () => {
  test('mid-over and end-of-over both point at the following over', () => {
    assert.deepEqual(nextOverAfter({ game: 3, innings: 1, over: 4, endOfOver: false }), { game: 3, innings: 1, over: 5 });
    assert.deepEqual(nextOverAfter({ game: 3, innings: 1, over: 4, endOfOver: true }), { game: 3, innings: 1, over: 5 });
  });

  test('end of innings moves to over 0 of the second innings, end of game to the next game', () => {
    assert.deepEqual(nextOverAfter({ game: 3, innings: 1, over: 9, endOfInnings: true }), { game: 3, innings: 2, over: 0 });
    assert.deepEqual(nextOverAfter({ game: 3, innings: 2, over: 7, endOfInnings: true, endOfGame: true }), { game: 4, innings: 1, over: 0 });
  });

  test('before the first ball it is game 1, innings 1, over 0', () => {
    assert.deepEqual(nextOverAfter(null), { game: 1, innings: 1, over: 0 });
  });
});
