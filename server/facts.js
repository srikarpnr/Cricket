// The fact sheet "Ask the match" is allowed to use. Everything in it is computed from stored
// balls by the scoring engine; the model only phrases what is already here.

function outcomeOf(ball) {
  if (ball.wicket) return `W (${ball.wicket.kind}, ${ball.wicket.playerOut})`;
  if (ball.extraType) return `${ball.extraType} ${ball.extras}${ball.runs ? ` + ${ball.runs} off the bat` : ''}`;
  return `${ball.runs} run${ball.runs === 1 ? '' : 's'}`;
}

const leader = (list, compare, shape) => {
  const first = [...list].sort(compare)[0];
  return first ? shape(first) : null;
};

export function buildFacts(match, card, balls) {
  const batters = card.innings.flatMap((i) => i.batters.map((b) => ({ ...b, team: i.battingTeam })));
  const bowlers = card.innings.flatMap((i) => i.bowlers.map((b) => ({ ...b, team: i.bowlingTeam })));
  return {
    match: match.title,
    venue: match.venue,
    format: `${match.overs} overs a side`,
    game: card.game,
    status: card.complete ? 'finished' : 'live',
    result: card.result,
    innings: card.innings.map((i) => ({
      number: i.number,
      battingTeam: i.battingTeam,
      bowlingTeam: i.bowlingTeam,
      score: `${i.runs}/${i.wickets}`,
      overs: i.overs,
      runRate: i.runRate,
      target: i.target,
      complete: i.complete,
      extras: i.extras,
      batting: i.batters.map((b) => ({
        name: b.name, runs: b.runs, balls: b.balls, fours: b.fours, sixes: b.sixes, strikeRate: b.strikeRate, status: b.out ? b.howOut : 'not out',
      })),
      bowling: i.bowlers.map((b) => ({ name: b.name, overs: b.overs, runs: b.runs, wickets: b.wickets, economy: b.economy })),
      fallOfWickets: i.fallOfWickets,
    })),
    current: card.current && {
      battingTeam: card.current.battingTeam,
      striker: card.current.striker,
      nonStriker: card.current.nonStriker,
      bowler: card.current.bowler,
      target: card.current.target,
      requiredRuns: card.current.requiredRuns,
      ballsLeft: card.current.ballsLeft,
      requiredRate: card.current.requiredRate,
    },
    leaders: {
      topScorer: leader(batters, (a, b) => b.runs - a.runs || a.balls - b.balls, (b) => ({ name: b.name, team: b.team, runs: b.runs, balls: b.balls })),
      bestBowler: leader(bowlers.filter((b) => b.legalBalls), (a, b) => b.wickets - a.wickets || a.runs - b.runs, (b) => ({ name: b.name, team: b.team, wickets: b.wickets, runs: b.runs, overs: b.overs })),
      mostSixes: leader(batters.filter((b) => b.sixes), (a, b) => b.sixes - a.sixes || b.runs - a.runs, (b) => ({ name: b.name, team: b.team, sixes: b.sixes })),
      mostFours: leader(batters.filter((b) => b.fours), (a, b) => b.fours - a.fours || b.runs - a.runs, (b) => ({ name: b.name, team: b.team, fours: b.fours })),
    },
    recentBalls: balls.slice(-12).map((b) => ({ ball: b.label, innings: b.innings, bowler: b.bowler, batter: b.striker, outcome: outcomeOf(b) })),
  };
}
