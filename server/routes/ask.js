import { Router } from 'express';
import { Summary } from '../db.js';
import { optionalAuth } from '../auth.js';
import { createLimiter } from '../limiter.js';
import { askMatch } from '../ask.js';
import { loadMatch } from './matches.js';

export const askRoutes = Router({ mergeParams: true });

// Each question is a paid model call, so it is rate limited per fan (or per address when logged out).
const limiter = createLimiter({ limit: 6, windowMs: 60_000 });
// A daily ceiling too, so logged-out traffic cannot spend the shared AI budget that commentary needs.
const daily = createLimiter({ limit: Number(process.env.ASK_DAILY_LIMIT) || 100, windowMs: 24 * 60 * 60_000 });

askRoutes.post('/ask', optionalAuth, loadMatch, async (req, res) => {
  const question = String(req.body?.question ?? '').trim();
  if (!question || question.length > 300) return res.status(400).json({ error: 'Question must be 1 to 300 characters' });
  const who = req.user?.id ?? req.ip;
  const limit = limiter.hit(who);
  if (!limit.ok) {
    res.set('Retry-After', String(Math.ceil(limit.retryAfterMs / 1000)));
    return res.status(429).json({ error: 'Too many questions, wait a minute', retryAfterMs: limit.retryAfterMs });
  }
  const today = daily.hit(who);
  if (!today.ok) {
    res.set('Retry-After', String(Math.ceil(today.retryAfterMs / 1000)));
    return res.status(429).json({ error: 'You have reached today\'s question limit', retryAfterMs: today.retryAfterMs });
  }
  res.json(await askMatch(req.match, question));
});

askRoutes.get('/summaries', loadMatch, async (req, res) => {
  const summaries = await Summary.find({ matchId: req.match._id }).sort({ createdAt: -1 }).limit(4).lean();
  res.json({ summaries: summaries.map(({ _id, __v, ...s }) => s) });
});
