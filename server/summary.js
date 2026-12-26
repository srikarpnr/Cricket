import { Ball, Match, Summary } from './db.js';
import { replay, scorecard } from './cricket.js';
import { chatJson } from './llm.js';
import { ungroundedNumbers } from './grounding.js';

function overByOver(balls, innings) {
  const runs = [];
  for (const b of balls) if (b.innings === innings) runs[b.over] = (runs[b.over] ?? 0) + b.runs + b.extras;
  return runs.map((r, i) => ({ over: i + 1, runs: r ?? 0 }));
}

function bowlingHighlight(inn) {
  const active = inn.bowlers.filter((b) => b.legalBalls);
  const best = [...active].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)[0];
  if (!best) return `${inn.bowlingTeam} kept going in the field.`;
  if (best.wickets) return `${best.name} took ${best.wickets} for ${best.runs} in ${best.overs} overs.`;
  const tightest = [...active].sort((a, b) => a.economy - b.economy)[0];
  return `${tightest.name} was the tightest, ${tightest.runs} runs from ${tightest.overs} overs.`;
}

// Deterministic summary from the scorecard alone; also the fallback when the AI is unavailable.
export function templateSummary(card, inningsNo, balls) {
  const inn = card.innings[inningsNo - 1];
  const overs = overByOver(balls, inningsNo);
  const facts = {
    team: inn.battingTeam,
    opponent: inn.bowlingTeam,
    score: `${inn.runs}/${inn.wickets}`,
    overs: inn.overs,
    runRate: inn.runRate,
    target: inn.target,
    targetSet: inn.number === 1 ? inn.runs + 1 : null,
    extras: inn.extras.total,
    batting: inn.batters.map((b) => ({ name: b.name, runs: b.runs, balls: b.balls, fours: b.fours, sixes: b.sixes, out: b.out })),
    bowling: inn.bowlers.map((b) => ({ name: b.name, overs: b.overs, runs: b.runs, wickets: b.wickets })),
    overByOver: overs,
    result: card.result,
  };
  const top = [...inn.batters].sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0];
  const bigOver = [...overs].sort((a, b) => b.runs - a.runs)[0];
  let summary = `${inn.battingTeam} made ${inn.runs}/${inn.wickets} in ${inn.overs} overs at ${inn.runRate} an over.`;
  if (inn.number === 1) summary += ` ${inn.bowlingTeam} need ${inn.runs + 1} to win.`;
  else if (card.result) summary += ` ${card.result}.`;
  const highlights = [
    `${top.name} top-scored with ${top.runs} off ${top.balls} balls.`,
    bowlingHighlight(inn),
    bigOver ? `The biggest over was over ${bigOver.over}, which went for ${bigOver.runs}.` : `${inn.extras.total} extras were conceded.`,
  ];
  return { summary, highlights, facts };
}

async function aiSummary(facts) {
  const out = await chatJson([
    {
      role: 'system',
      content: 'You write the innings summary for a live cricket app. Use only the facts given; every number you write must '
        + 'appear in them. Reply as JSON: {"summary": "2 sentences", "highlights": ["exactly 3 short highlights"]}',
    },
    { role: 'user', content: JSON.stringify(facts) },
  ], { purpose: 'summary', timeoutMs: 12_000, maxTokens: 300, temperature: 0.5 });
  const summary = String(out.summary ?? '').trim();
  const highlights = Array.isArray(out.highlights) ? out.highlights.map((h) => String(h).trim()).filter(Boolean) : [];
  if (!summary || highlights.length !== 3) throw new Error('Summary did not have a summary and exactly 3 highlights');
  const invented = [summary, ...highlights].flatMap((line) => ungroundedNumbers(line, facts));
  if (invented.length) throw new Error(`Summary invented numbers: ${invented.join(', ')}`);
  return { summary, highlights };
}

// Ball hook: when an innings ends, store and broadcast its summary.
export function createSummaries({ bus }) {
  return async function summarise(ball) {
    if (!ball.endOfInnings) return;
    const match = await Match.findById(ball.matchId).lean();
    const balls = await Ball.find({ matchId: ball.matchId, game: ball.game }).sort({ seq: 1 }).lean();
    const card = scorecard(replay(match, ball.game, balls));
    const { summary: text, highlights, facts } = templateSummary(card, ball.innings, balls);
    let result = { summary: text, highlights, source: 'template' };
    try {
      result = { ...(await aiSummary(facts)), source: 'ai' };
    } catch (err) {
      if (process.env.OPENROUTER_API_KEY) console.warn('AI innings summary fell back to template:', err.message);
    }
    const key = { matchId: ball.matchId, game: ball.game, innings: ball.innings };
    await Summary.updateOne(key, { $set: result }, { upsert: true });
    bus.publish('summary', { ...key, ...result });
  };
}
