import { Router } from 'express';
import { Ball, Match } from '../db.js';
import { requireRole } from '../auth.js';
import { nextOverAfter, replay, scorecard } from '../cricket.js';
import { ballMessage, FORCEABLE } from '../simulator.js';

const MAX_BALLS = 5000;

async function summaryOf(match) {
  const last = await Ball.findOne({ matchId: match._id }).sort({ seq: -1 }).lean();
  return {
    id: match._id,
    title: match.title,
    venue: match.venue,
    overs: match.overs,
    teams: match.teams,
    status: 'live',
    game: last?.game ?? 1,
    lastSeq: last?.seq ?? 0,
    score: last?.score ?? null,
    result: last?.endOfGame ? last.result : null,
    nextOver: nextOverAfter(last),
  };
}

export async function loadMatch(req, res, next) {
  req.match = await Match.findById(req.params.id).lean();
  if (!req.match) return res.status(404).json({ error: 'No such match' });
  next();
}

export function matchRoutes({ bus }) {
  const router = Router();

  router.get('/', async (req, res) => {
    const matches = await Match.find().lean();
    res.json({ matches: await Promise.all(matches.map(summaryOf)) });
  });

  router.get('/:id', loadMatch, async (req, res) => {
    const summary = await summaryOf(req.match);
    const balls = await Ball.find({ matchId: req.match._id, game: summary.game }).sort({ seq: 1 }).lean();
    res.json({
      match: summary,
      scorecard: scorecard(replay(req.match, summary.game, balls)),
      recent: balls.slice(-30).map(ballMessage),
    });
  });

  router.get('/:id/balls', loadMatch, async (req, res) => {
    const since = Number(req.query.since ?? 0);
    const limit = req.query.limit === undefined ? MAX_BALLS : Number(req.query.limit);
    if (!Number.isInteger(since) || since < 0) return res.status(400).json({ error: 'since must be a non-negative integer' });
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_BALLS) return res.status(400).json({ error: `limit must be 1 to ${MAX_BALLS}` });
    const docs = await Ball.find({ matchId: req.match._id, seq: { $gt: since } }).sort({ seq: 1 }).limit(limit + 1).lean();
    res.json({ balls: docs.slice(0, limit).map(ballMessage), hasMore: docs.length > limit });
  });

  // The simulator may run on another instance, so the command goes over the bus to whoever leads.
  router.post('/:id/simulate', requireRole('admin'), loadMatch, (req, res) => {
    const action = req.body?.action ?? 'ball';
    const outcome = req.body?.outcome ?? null;
    if (!['ball', 'restart'].includes(action)) return res.status(400).json({ error: 'action must be "ball" or "restart"' });
    if (outcome !== null && !FORCEABLE.includes(outcome)) return res.status(400).json({ error: `outcome must be one of ${FORCEABLE.join(', ')}` });
    bus.publish('simulate', { matchId: req.match._id, action, outcome });
    res.status(202).json({ accepted: true, action, outcome });
  });

  return router;
}
