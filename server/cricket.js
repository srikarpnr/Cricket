// Pure cricket scoring. Every number shown anywhere (scoreboard, simulator, Ask facts) comes from
// replaying stored balls through applyBall, so the three can never disagree.

export const oversText = (legalBalls) => `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;

export const runRate = (runs, legalBalls) => (legalBalls ? Number(((runs * 6) / legalBalls).toFixed(2)) : 0);

const round1 = (n) => Number(n.toFixed(1));

function newBatter(name) {
  return { name, runs: 0, balls: 0, fours: 0, sixes: 0, out: false, howOut: null };
}

function newInnings(match, number, battingIdx, target = null) {
  const batting = match.teams[battingIdx];
  const bowling = match.teams[1 - battingIdx];
  return {
    number,
    battingIdx,
    battingTeam: batting.name,
    bowlingTeam: bowling.name,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    legalInOver: 0,
    extras: { wide: 0, noball: 0, bye: 0, legbye: 0, total: 0 },
    batters: [newBatter(batting.players[0]), newBatter(batting.players[1])],
    bowlers: [],
    fallOfWickets: [],
    striker: batting.players[0],
    nonStriker: batting.players[1],
    nextBatter: 2,
    currentBowler: null,
    target,
    complete: false,
  };
}

// Odd games: the first team bats first; even games swap, so the looping demo alternates.
export function newGame(match, game) {
  return { game, overs: match.overs, match, innings: [newInnings(match, 1, (game - 1) % 2)], complete: false, result: null };
}

function howOut(wicket, bowler) {
  switch (wicket.kind) {
    case 'bowled': return `b ${bowler}`;
    case 'caught': return `c ${wicket.fielder} b ${bowler}`;
    case 'lbw': return `lbw b ${bowler}`;
    case 'stumped': return `st ${wicket.fielder} b ${bowler}`;
    case 'run out': return `run out (${wicket.fielder})`;
    default: return wicket.kind;
  }
}

function runsActuallyRun(ball) {
  if (ball.extraType === 'wide') return ball.extras - 1;
  if (ball.extraType === 'bye' || ball.extraType === 'legbye') return ball.extras;
  return ball.runs;
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function finishInnings(state, inn) {
  inn.complete = true;
  inn.currentBowler = null;
  if (inn.number === 1) {
    state.innings.push(newInnings(state.match, 2, 1 - inn.battingIdx, inn.runs + 1));
    return;
  }
  const first = state.innings[0];
  state.complete = true;
  if (inn.runs >= inn.target) state.result = `${inn.battingTeam} won by ${plural(10 - inn.wickets, 'wicket')}`;
  else if (inn.runs === inn.target - 1) state.result = 'Match tied';
  else state.result = `${first.battingTeam} won by ${plural(inn.target - 1 - inn.runs, 'run')}`;
}

// Applies one delivery to the game state (mutating it) and returns the state.
export function applyBall(state, ball) {
  const inn = state.innings.at(-1);
  const batter = inn.batters.find((b) => b.name === ball.striker);
  let bowler = inn.bowlers.find((b) => b.name === ball.bowler);
  if (!bowler) {
    bowler = { name: ball.bowler, legalBalls: 0, runs: 0, wickets: 0 };
    inn.bowlers.push(bowler);
  }
  inn.currentBowler = ball.bowler;

  inn.runs += ball.runs + ball.extras;
  inn.extras.total += ball.extras;
  if (ball.extraType) inn.extras[ball.extraType] += ball.extras;
  // Wides and no-balls are the bowler's fault; byes and leg-byes are not.
  if (ball.extraType === 'wide' || ball.extraType === 'noball') bowler.runs += ball.extras;
  if (!ball.extraType || ball.extraType === 'noball') bowler.runs += ball.runs;
  // A batter faces every delivery except a wide.
  if (ball.extraType !== 'wide') batter.balls += 1;
  batter.runs += ball.runs;
  if (ball.runs === 4) batter.fours += 1;
  if (ball.runs === 6) batter.sixes += 1;

  if (ball.legal) {
    inn.legalBalls += 1;
    inn.legalInOver += 1;
    bowler.legalBalls += 1;
  }

  if (ball.wicket) {
    inn.wickets += 1;
    const out = inn.batters.find((b) => b.name === ball.wicket.playerOut);
    out.out = true;
    out.howOut = howOut(ball.wicket, ball.bowler);
    if (ball.wicket.kind !== 'run out') bowler.wickets += 1;
    inn.fallOfWickets.push({ wicket: inn.wickets, runs: inn.runs, overs: oversText(inn.legalBalls), player: out.name });
    const players = state.match.teams[inn.battingIdx].players;
    const next = inn.wickets < 10 ? players[inn.nextBatter] : null;
    if (next) {
      inn.batters.push(newBatter(next));
      inn.nextBatter += 1;
    }
    if (out.name === inn.striker) inn.striker = next;
    else inn.nonStriker = next;
  } else if (runsActuallyRun(ball) % 2 === 1) {
    [inn.striker, inn.nonStriker] = [inn.nonStriker, inn.striker];
  }

  if (ball.legal && inn.legalInOver === 6) {
    inn.legalInOver = 0;
    inn.currentBowler = null;
    [inn.striker, inn.nonStriker] = [inn.nonStriker, inn.striker];
  }

  const chased = inn.number === 2 && inn.runs >= inn.target;
  if (inn.wickets === 10 || inn.legalBalls === state.overs * 6 || chased) finishInnings(state, inn);
  return state;
}

// The first over that has not started yet, judged from the last stored ball.
export function nextOverAfter(lastBall) {
  if (!lastBall) return { game: 1, innings: 1, over: 0 };
  if (lastBall.endOfGame) return { game: lastBall.game + 1, innings: 1, over: 0 };
  if (lastBall.endOfInnings) return { game: lastBall.game, innings: lastBall.innings + 1, over: 0 };
  return { game: lastBall.game, innings: lastBall.innings, over: lastBall.over + 1 };
}

export function replay(match, game, balls) {
  const state = newGame(match, game);
  for (const ball of balls) applyBall(state, ball);
  return state;
}

function publicInnings(inn, overs) {
  return {
    number: inn.number,
    battingTeam: inn.battingTeam,
    bowlingTeam: inn.bowlingTeam,
    runs: inn.runs,
    wickets: inn.wickets,
    legalBalls: inn.legalBalls,
    overs: oversText(inn.legalBalls),
    maxOvers: overs,
    runRate: runRate(inn.runs, inn.legalBalls),
    extras: { ...inn.extras },
    batters: inn.batters.map((b) => ({ ...b, strikeRate: b.balls ? round1((b.runs * 100) / b.balls) : 0 })),
    bowlers: inn.bowlers.map((b) => ({ ...b, overs: oversText(b.legalBalls), economy: runRate(b.runs, b.legalBalls) })),
    fallOfWickets: inn.fallOfWickets.map((f) => ({ ...f })),
    target: inn.target,
    complete: inn.complete,
  };
}

function creaseFigures(inn, name) {
  const b = inn.batters.find((x) => x.name === name);
  return b ? { name, runs: b.runs, balls: b.balls } : null;
}

export function scorecard(state) {
  const inn = state.innings.at(-1);
  let current = null;
  if (!state.complete) {
    const bowler = inn.bowlers.find((b) => b.name === inn.currentBowler);
    const ballsLeft = state.overs * 6 - inn.legalBalls;
    const requiredRuns = inn.target ? inn.target - inn.runs : null;
    current = {
      innings: inn.number,
      battingTeam: inn.battingTeam,
      bowlingTeam: inn.bowlingTeam,
      striker: creaseFigures(inn, inn.striker),
      nonStriker: creaseFigures(inn, inn.nonStriker),
      bowler: bowler ? { name: bowler.name, overs: oversText(bowler.legalBalls), runs: bowler.runs, wickets: bowler.wickets } : null,
      over: Math.floor(inn.legalBalls / 6),
      legalInOver: inn.legalInOver,
      target: inn.target,
      requiredRuns,
      ballsLeft,
      requiredRate: requiredRuns === null ? null : runRate(requiredRuns, ballsLeft),
    };
  }
  return {
    game: state.game,
    overs: state.overs,
    complete: state.complete,
    result: state.result,
    innings: state.innings.map((i) => publicInnings(i, state.overs)),
    current,
  };
}
