import { Router } from 'express';
import { ChatMessage } from '../db.js';
import { requireAuth } from '../auth.js';
import { createLimiter } from '../limiter.js';
import { moderate } from '../chat.js';
import { loadMatch } from './matches.js';

const publicMessage = (m) => ({ id: String(m._id), userId: String(m.userId), userName: m.userName, text: m.text, createdAt: m.createdAt });

export function chatRoutes({ bus }) {
  const router = Router({ mergeParams: true });
  const limiter = createLimiter({ limit: 5, windowMs: 10_000 });
  // A daily ceiling per fan, so one account cannot burn the shared moderation budget and close chat for everyone.
  const daily = createLimiter({ limit: Number(process.env.CHAT_DAILY_LIMIT) || 200, windowMs: 24 * 60 * 60_000 });

  router.get('/chat', loadMatch, async (req, res) => {
    const messages = await ChatMessage.find({ matchId: req.match._id, status: 'ok' }).sort({ createdAt: -1 }).limit(50).lean();
    res.json({ messages: messages.reverse().map(publicMessage) });
  });

  router.post('/chat', requireAuth, loadMatch, async (req, res) => {
    const text = String(req.body?.text ?? '').trim();
    if (!text || text.length > 280) return res.status(400).json({ error: 'Message must be 1 to 280 characters' });
    // Counted before moderation, so a burst of parallel requests is limited even while the AI is thinking.
    const limit = limiter.hit(req.user.id);
    if (!limit.ok) {
      res.set('Retry-After', String(Math.ceil(limit.retryAfterMs / 1000)));
      return res.status(429).json({ error: 'Slow down: 5 messages per 10 seconds', retryAfterMs: limit.retryAfterMs });
    }
    const today = daily.hit(req.user.id);
    if (!today.ok) {
      res.set('Retry-After', String(Math.ceil(today.retryAfterMs / 1000)));
      return res.status(429).json({ error: 'You have reached today\'s chat limit', retryAfterMs: today.retryAfterMs });
    }

    const verdict = await moderate(text);
    if (verdict.unavailable) return res.status(503).json({ error: verdict.reason });
    const doc = await ChatMessage.create({
      matchId: req.match._id,
      userId: req.user.id,
      userName: req.user.name,
      text,
      status: verdict.allowed ? 'ok' : 'blocked',
      reason: verdict.reason,
    });
    if (!verdict.allowed) return res.status(422).json({ error: 'Message blocked by moderation', reason: verdict.reason });

    const message = publicMessage(doc);
    bus.publish('chat', { matchId: req.match._id, message });
    res.status(201).json({ message });
  });

  return router;
}
