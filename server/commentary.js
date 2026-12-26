import { Ball } from './db.js';
import { chatJson } from './llm.js';
import { ungroundedNumbers } from './grounding.js';

const VIEWER_WINDOW_MS = 60_000;

const pickBy = (seq, lines) => lines[seq % lines.length];

function wicketLine(ball) {
  const { kind, playerOut, fielder } = ball.wicket;
  switch (kind) {
    case 'caught': return `OUT! ${playerOut} holes out, ${fielder} takes the catch off ${ball.bowler}.`;
    case 'bowled': return `OUT! Bowled him! ${ball.bowler} knocks back ${playerOut}'s stumps.`;
    case 'lbw': return `OUT! Trapped in front, ${playerOut} goes lbw to ${ball.bowler}.`;
    case 'stumped': return `OUT! ${playerOut} charges and misses, ${fielder} whips the bails off.`;
    default: return `OUT! ${playerOut} is run out by ${fielder}, a terrible mix-up.`;
  }
}

// The non-AI line used when no fan is watching, the AI is down, or its line fails the number check.
export function templateLine(ball) {
  const { striker, bowler, runs, seq } = ball;
  if (ball.wicket) return wicketLine(ball);
  if (ball.extraType === 'wide') return pickBy(seq, [`Wide from ${bowler}, too far down the leg side.`, `${bowler} strays wide, an extra to the total.`]);
  if (ball.extraType === 'noball') return runs ? `No-ball from ${bowler}, and ${striker} cashes in for ${runs}.` : `No-ball! ${bowler} oversteps.`;
  if (ball.extraType === 'legbye') return `Off the pad, and they scamper a leg-bye.`;
  if (ball.extraType === 'bye') return `Past everyone, they steal a bye.`;
  if (runs === 6) return pickBy(seq, [`SIX! ${striker} launches ${bowler} into the stands.`, `SIX! ${striker} clears the rope with ease.`]);
  if (runs === 4) return pickBy(seq, [`FOUR! ${striker} finds the gap off ${bowler}.`, `FOUR! Crunched through the covers by ${striker}.`]);
  if (runs === 0) return pickBy(seq, [`Dot ball, ${bowler} beats ${striker}.`, `Solid defence from ${striker}.`, `Tight from ${bowler}, no run.`]);
  return pickBy(seq, [`${striker} works ${bowler} away for ${runs}.`, `Pushed into the gap, ${striker} takes ${runs}.`]);
}

// Only what this delivery recorded goes to the model, so it has nothing else to draw numbers from.
function deliveryFacts(ball) {
  return {
    ball: ball.label,
    over: ball.over,
    ballInOver: ball.ball,
    innings: ball.innings,
    bowler: ball.bowler,
    batter: ball.striker,
    runsOffBat: ball.runs,
    extras: ball.extras,
    extraType: ball.extraType,
    wicket: ball.wicket,
    scoreAfter: `${ball.score.runs}/${ball.score.wickets} in ${ball.score.overs} overs`,
    target: ball.score.target,
  };
}

export async function aiLine(ball) {
  const facts = deliveryFacts(ball);
  const out = await chatJson([
    {
      role: 'system',
      content: 'You are a lively TV cricket commentator. Write ONE line (max 22 words) about this single delivery. '
        + 'Use only the facts given. Never mention a number, score, record or statistic that is not in the facts. '
        + 'Reply as JSON: {"line": "..."}',
    },
    { role: 'user', content: JSON.stringify(facts) },
  ], { purpose: 'commentary', timeoutMs: 4000, maxTokens: 80, temperature: 0.8 });
  const line = String(out.line ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
  if (!line) throw new Error('Empty commentary line');
  const invented = ungroundedNumbers(line, facts);
  if (invented.length) throw new Error(`Commentary invented numbers: ${invented.join(', ')}`);
  return line;
}

// Ball hook: one line per ball, published after the ball so a slow model never delays the feed.
// The model is used only while a fan was connected recently; otherwise a template line keeps
// every ball covered at no cost.
export function createCommentary({ bus }) {
  let lastViewerAt = 0;
  bus.subscribe(({ type, payload }) => {
    if (type === 'presence' && payload.count > 0) lastViewerAt = payload.at;
  });

  return async function commentOn(ball) {
    let text = templateLine(ball);
    let source = 'template';
    if (Date.now() - lastViewerAt < VIEWER_WINDOW_MS) {
      try {
        text = await aiLine(ball);
        source = 'ai';
      } catch (err) {
        if (process.env.OPENROUTER_API_KEY) console.warn(`AI commentary fell back to template (ball ${ball.seq}): ${err.message}`);
      }
    }
    await Ball.updateOne({ matchId: ball.matchId, seq: ball.seq }, { commentary: text, commentarySource: source });
    bus.publish('commentary', { matchId: ball.matchId, ballSeq: ball.seq, text, source });
  };
}
