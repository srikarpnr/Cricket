export const BUCKETS = ['0-5', '6-10', '11+'];

// Same rule as the server: the first over that has not started yet.
export function nextOverAfter(ball) {
  if (!ball) return { game: 1, innings: 1, over: 0 };
  if (ball.endOfGame) return { game: ball.game + 1, innings: 1, over: 0 };
  if (ball.endOfInnings) return { game: ball.game, innings: ball.innings + 1, over: 0 };
  return { game: ball.game, innings: ball.innings, over: ball.over + 1 };
}

export function legalBalls(oversText) {
  const [overs, balls] = String(oversText ?? '0.0').split('.').map(Number);
  return overs * 6 + (balls || 0);
}

export function tokenFor(ball) {
  if (ball.wicket) return { text: 'W', kind: 'wicket', label: `Wicket, ${ball.wicket.playerOut} ${ball.wicket.kind}` };
  if (ball.extraType === 'wide') return { text: 'wd', kind: 'extra', label: 'Wide' };
  if (ball.extraType === 'noball') return { text: ball.runs ? `nb${ball.runs}` : 'nb', kind: 'extra', label: ball.runs ? `No-ball plus ${ball.runs}` : 'No-ball' };
  if (ball.extraType === 'legbye') return { text: 'lb', kind: 'extra', label: 'Leg-bye' };
  if (ball.extraType === 'bye') return { text: 'b', kind: 'extra', label: 'Bye' };
  if (ball.runs === 4) return { text: '4', kind: 'four', label: 'Four' };
  if (ball.runs === 6) return { text: '6', kind: 'six', label: 'Six' };
  if (ball.runs === 0) return { text: '', kind: 'dot', label: 'Dot ball' };
  return { text: String(ball.runs), kind: 'run', label: `${ball.runs} run${ball.runs === 1 ? '' : 's'}` };
}

// Shown to people, so overs are counted from 1 here even though the API counts from 0.
export const overName = (over) => `over ${over + 1}`;
