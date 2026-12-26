import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyBall, newGame, scorecard } from '../server/cricket.js';
import { buildFacts } from '../server/facts.js';
import { answerFrom, REFUSAL } from '../server/ask.js';
import { templateSummary } from '../server/summary.js';
import { ungroundedNumbers } from '../server/grounding.js';
import { demoMatch } from '../server/teams.js';

const match = demoMatch(2);

function playedGame() {
  const state = newGame(match, 1);
  const balls = [];
  const bowl = (fields) => {
    const inn = state.innings.at(-1);
    const ball = { innings: inn.number, over: Math.floor(inn.legalBalls / 6), label: '', striker: inn.striker, nonStriker: inn.nonStriker, bowler: inn.legalBalls < 6 ? 'Callum Shaw' : 'Jack Mills', runs: 0, extras: 0, extraType: null, legal: true, wicket: null, ...fields };
    balls.push(ball);
    applyBall(state, ball);
  };
  bowl({ runs: 4 });
  bowl({ runs: 6 });
  bowl({ runs: 1 });
  bowl({ wicket: { kind: 'bowled', playerOut: state.innings[0].striker } });
  bowl({ runs: 6 });
  bowl({ runs: 2 });
  return { state, balls };
}

test('facts name the top scorer and best bowler from the scorecard', () => {
  const { state, balls } = playedGame();
  const facts = buildFacts(match, scorecard(state), balls);
  assert.equal(facts.leaders.topScorer.name, 'Arjun Rao');
  assert.equal(facts.leaders.topScorer.runs, 11);
  assert.equal(facts.leaders.bestBowler.name, 'Callum Shaw');
  assert.equal(facts.leaders.bestBowler.wickets, 1);
  assert.equal(facts.leaders.mostSixes.name, 'Arjun Rao');
  assert.equal(facts.innings[0].score, '19/1');
});

test('a grounded answer passes through', () => {
  const { state, balls } = playedGame();
  const facts = buildFacts(match, scorecard(state), balls);
  const out = answerFrom(facts, { answer: 'Arjun Rao is the top scorer with 11 runs.', answerable: true });
  assert.deepEqual(out, { answer: 'Arjun Rao is the top scorer with 11 runs.', grounded: true });
});

test('an answer with an invented number becomes a refusal', () => {
  const { state, balls } = playedGame();
  const facts = buildFacts(match, scorecard(state), balls);
  const out = answerFrom(facts, { answer: 'Arjun Rao has 47 runs.', answerable: true });
  assert.equal(out.answer, REFUSAL);
  assert.equal(out.grounded, false);
});

test('a question the data cannot answer is refused', () => {
  const { state, balls } = playedGame();
  const facts = buildFacts(match, scorecard(state), balls);
  const out = answerFrom(facts, { answer: 'India, surely.', answerable: false });
  assert.equal(out.answer, REFUSAL);
});

test('an empty model answer is refused', () => {
  const { state, balls } = playedGame();
  assert.equal(answerFrom(buildFacts(match, scorecard(state), balls), {}).answer, REFUSAL);
});

test('the template innings summary has exactly 3 highlights, every number grounded', () => {
  const { state, balls } = playedGame();
  const card = scorecard(state);
  const { summary, highlights, facts } = templateSummary(card, 1, balls);
  assert.equal(highlights.length, 3);
  assert.ok(summary.includes('Indigo Tigers'));
  for (const line of [summary, ...highlights]) assert.deepEqual(ungroundedNumbers(line, facts), [], line);
});

test('a number planted in the question cannot ground the answer', () => {
  const { state, balls } = playedGame();
  const facts = buildFacts(match, scorecard(state), balls);
  const out = answerFrom(facts, { answer: 'Yes, Arjun Rao is on 99.', answerable: true });
  assert.equal(out.answer, REFUSAL);
});
