import { Router } from 'express';
import { Summary } from '../db.js';
import { optionalAuth } from '../auth.js';
import { createLimiter } from '../limiter.js';
import { askMatch } from '../ask.js';
import { loadMatch } from './matches.js';

export const askRoutes = Router({ mergeParams: true });

// Each question is a paid model call, so it is rate limited per fan (or per address when logged out).
const limiter = createLimiter({ limit: 6, windowMs: 60_000 });
// Signed-in fans get their own daily ceiling. Logged-out questions share one daily budget, so a
// flood from anonymous addresses can never use up what signed-in fans or commentary need.
const DAY = 24 * 60 * 60_000;
const perFan = createLimiter({ limit: Number(process.env.ASK_DAILY_LIMIT) || 100, windowMs: DAY });
const anonymous = createLimiter({ limit: Number(process.env.ASK_ANON_DAILY_LIMIT) || 1000, windowMs: DAY });
const anonymousPerAddress = createLimiter({ limit: 30, windowMs: DAY });

askRoutes.post('/ask', optionalAuth, loadMatch, async (req, res) => {
  const question = String(req.body?.question ?? '').trim();
  if (!question || question.length > 300) return res.status(400).json({ error: 'Question must be 1 to 300 characters' });
  const who = req.user?.id ?? req.ip;
  const limit = limiter.hit(who);
  if (!limit.ok) {
    res.set('Retry-After', String(Math.ceil(limit.retryAfterMs / 1000)));
    return res.status(429).json({ error: 'Too many questions, wait a minute', retryAfterMs: limit.retryAfterMs });
  }
  // One address cannot drain the shared anonymous budget: its own daily share is checked first.
  const anonymousToday = () => {
    const own = anonymousPerAddress.hit(req.ip);
    return own.ok ? anonymous.hit('all') : own;
  };
  const today = req.user ? perFan.hit(req.user.id) : anonymousToday();
  if (!today.ok) {
    res.set('Retry-After', String(Math.ceil(today.retryAfterMs / 1000)));
    const error = req.user ? 'You have reached today\'s question limit' : 'Sign in to keep asking today';
    return res.status(429).json({ error, retryAfterMs: today.retryAfterMs });
  }
  res.json(await askMatch(req.match, question));
});

askRoutes.get('/summaries', loadMatch, async (req, res) => {
  const summaries = await Summary.find({ matchId: req.match._id }).sort({ createdAt: -1 }).limit(4).lean();
  res.json({ summaries: summaries.map(({ _id, __v, ...s }) => s) });
});
