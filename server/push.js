import { Router } from 'express';
import { sendNotification, setVapidDetails } from 'web-push';
import { Match, PushSub } from './db.js';
import { createLimiter } from './limiter.js';

// The server POSTs to whatever endpoint a browser hands it, so only the real push services are
// allowed; anything else (internal addresses, look-alike hosts) would turn this into SSRF.
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/,
  /(^|\.)push\.services\.mozilla\.com$/,
  /(^|\.)push\.apple\.com$/,
  /(^|\.)notify\.windows\.com$/,
];

export function isPushEndpoint(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  return url.protocol === 'https:' && !url.port && PUSH_HOSTS.some((re) => re.test(url.hostname));
}

export function wicketNotice(ball) {
  const { kind, playerOut } = ball.wicket;
  const how = kind === 'lbw' ? 'LBW' : kind[0].toUpperCase() + kind.slice(1);
  const by = kind === 'run out' ? '' : ` off ${ball.bowler}`;
  const { battingTeam, runs, wickets, overs } = ball.score;
  return {
    title: `Wicket! ${playerOut} is out`,
    body: `${how}${by}. ${battingTeam} ${runs}/${wickets} (${overs} ov)`,
    url: `/match/${ball.matchId}`,
  };
}

let configured = false;
function enabled() {
  const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT } = process.env;
  if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) return false;
  if (!configured) {
    setVapidDetails(VAPID_SUBJECT || 'mailto:admin@krikbuzz.dev', VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
    configured = true;
  }
  return true;
}

const validKey = (k) => typeof k === 'string' && k.length > 0 && k.length <= 200;

export function pushRoutes() {
  const router = Router();
  const limiter = createLimiter({ limit: 20, windowMs: 60 * 60_000 });

  router.get('/key', (req, res) => {
    if (!enabled()) return res.status(404).json({ error: 'Wicket alerts are not set up on this server' });
    res.json({ publicKey: process.env.VAPID_PUBLIC_KEY });
  });

  router.post('/subscribe', async (req, res) => {
    if (!enabled()) return res.status(404).json({ error: 'Wicket alerts are not set up on this server' });
    const sub = req.body?.subscription;
    const matchId = String(req.body?.matchId ?? '').slice(0, 40);
    if (!matchId || !isPushEndpoint(sub?.endpoint) || !validKey(sub?.keys?.p256dh) || !validKey(sub?.keys?.auth)) {
      return res.status(400).json({ error: 'Invalid push subscription' });
    }
    if (!limiter.hit(req.ip).ok) return res.status(429).json({ error: 'Too many subscriptions from this address' });
    if (!(await Match.exists({ _id: matchId }))) return res.status(400).json({ error: 'No such match' });
    // Keys are written only when the subscription is new, so someone who learns an endpoint
    // cannot swap in their own keys and break that browser's alerts.
    await PushSub.updateOne(
      { endpoint: sub.endpoint },
      { $set: { matchId }, $setOnInsert: { keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } } },
      { upsert: true },
    );
    res.status(201).json({ subscribed: true });
  });

  // The endpoint is an unguessable capability URL issued to that browser by its push service,
  // so knowing it is what proves ownership.
  router.post('/unsubscribe', async (req, res) => {
    if (!isPushEndpoint(req.body?.endpoint)) return res.status(400).json({ error: 'Invalid push endpoint' });
    if (!limiter.hit(req.ip).ok) return res.status(429).json({ error: 'Too many requests from this address' });
    await PushSub.deleteOne({ endpoint: req.body.endpoint });
    res.status(204).end();
  });

  return router;
}

// Ball hook: a wicket alert to every subscriber of the match. A wicket is old news fast, so the
// push service may drop it after a minute; dead subscriptions are removed as they are found.
export async function pushWicket(ball) {
  if (!ball.wicket || !enabled()) return;
  const payload = JSON.stringify(wicketNotice(ball));
  const subs = await PushSub.find({ matchId: ball.matchId }).lean();
  for (let i = 0; i < subs.length; i += 50) {
    const batch = subs.slice(i, i + 50);
    const results = await Promise.allSettled(batch.map((s) => sendNotification({ endpoint: s.endpoint, keys: s.keys }, payload, { TTL: 60 })));
    const gone = batch.filter((s, j) => [404, 410].includes(results[j].reason?.statusCode)).map((s) => s.endpoint);
    if (gone.length) await PushSub.deleteMany({ endpoint: { $in: gone } });
    const failed = results.filter((r) => r.status === 'rejected' && ![404, 410].includes(r.reason?.statusCode));
    if (failed.length) console.warn(`Wicket push: ${failed.length} of ${batch.length} sends failed`);
  }
}
