import { Router } from 'express';
import { Ball, Prediction } from '../db.js';
import { requireAuth } from '../auth.js';
import { nextOverAfter } from '../cricket.js';
import { BUCKETS, isOpen, leaderboard, publicPrediction } from '../predictions.js';
import { loadMatch } from './matches.js';

export const predictionRoutes = Router({ mergeParams: true });

predictionRoutes.post('/predictions', requireAuth, loadMatch, async (req, res) => {
  const innings = Number(req.body?.innings);
  const over = Number(req.body?.over);
  const bucket = req.body?.bucket;
  if (![1, 2].includes(innings)) return res.status(400).json({ error: 'innings must be 1 or 2' });
  if (!Number.isInteger(over) || over < 0 || over >= req.match.overs) {
    return res.status(400).json({ error: `over must be 0 to ${req.match.overs - 1} (0 is the first over)` });
  }
  if (!BUCKETS.includes(bucket)) return res.status(400).json({ error: `bucket must be one of ${BUCKETS.join(', ')}` });

  const last = await Ball.findOne({ matchId: req.match._id }).sort({ seq: -1 }).lean();
  const next = nextOverAfter(last);
  if (!isOpen({ innings, over }, next, req.match.overs)) {
    return res.status(409).json({ error: 'That over has started, predictions are locked', code: 'OVER_LOCKED', nextOver: next });
  }

  try {
    const prediction = await Prediction.create({
      matchId: req.match._id, game: next.game, innings, over, bucket, userId: req.user.id, userName: req.user.name,
    });
    res.status(201).json({ prediction: publicPrediction(prediction) });
  } catch (err) {
    if (err.code === 11000) return res.status(409).json({ error: 'You already predicted this over', code: 'ALREADY_PREDICTED' });
    throw err;
  }
});

predictionRoutes.get('/predictions/me', requireAuth, loadMatch, async (req, res) => {
  const predictions = await Prediction.find({ matchId: req.match._id, userId: req.user.id }).sort({ createdAt: -1 }).limit(30).lean();
  res.json({ predictions: predictions.map(publicPrediction) });
});

predictionRoutes.get('/leaderboard', loadMatch, async (req, res) => {
  res.json({ leaderboard: await leaderboard(req.match._id) });
});
