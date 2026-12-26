import { Router } from 'express';
import { User } from '../db.js';
import { checkPassword, hashPassword, publicUser, requireAuth, signToken } from '../auth.js';
import { createLimiter } from '../limiter.js';

export const authRoutes = Router();

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// Only failed logins stay counted, so a fan who types the right password is never slowed down.
const failedLogins = createLimiter({ limit: 10, windowMs: 10 * 60_000 });
// An outer cap per address across all emails: one client cannot spray guesses over many accounts
// or fill the per-email limiter with fresh keys.
const failedLoginsPerAddress = createLimiter({ limit: 50, windowMs: 10 * 60_000 });
// High enough for a test script creating many fans from one machine, low enough to stop a flood.
const signups = createLimiter({ limit: 120, windowMs: 10 * 60_000 });

function tooMany(res, retryAfterMs, message) {
  res.set('Retry-After', String(Math.ceil(retryAfterMs / 1000)));
  return res.status(429).json({ error: message });
}

function badRequest(message) {
  return Object.assign(new Error(message), { status: 400 });
}

authRoutes.post('/signup', async (req, res) => {
  const email = String(req.body?.email ?? '').trim().toLowerCase();
  const password = String(req.body?.password ?? '');
  const name = String(req.body?.name ?? '').trim();
  if (!EMAIL.test(email) || email.length > 160) throw badRequest('Enter a valid email address');
  if (password.length < 8 || password.length > 128) throw badRequest('Password must be 8 to 128 characters');
  if (!name || name.length > 60) throw badRequest('Name must be 1 to 60 characters');
  const limit = signups.hit(req.ip);
  if (!limit.ok) return tooMany(res, limit.retryAfterMs, 'Too many sign-ups from this address, try again later');

  try {
    // Role is never read from the request: every signup is a fan.
    const user = await User.create({ email, name, passwordHash: await hashPassword(password), role: 'fan' });
    res.status(201).json({ token: signToken(user), user: publicUser(user) });
  } catch (err) {
    if (err.code === 11000) return res.status(409).json({ error: 'An account with this email already exists' });
    throw err;
  }
});

authRoutes.post('/login', async (req, res) => {
  const email = String(req.body?.email ?? '').trim().toLowerCase();
  const password = String(req.body?.password ?? '');
  const key = `${req.ip}|${email.slice(0, 160)}`;
  // The attempt is counted before the slow password check, so parallel guesses cannot all pass
  // the limit together; a correct password hands the slot back.
  const outer = failedLoginsPerAddress.hit(req.ip);
  if (!outer.ok) return tooMany(res, outer.retryAfterMs, 'Too many wrong passwords, try again later');
  const lock = failedLogins.hit(key);
  if (!lock.ok) {
    failedLoginsPerAddress.release(req.ip);
    return tooMany(res, lock.retryAfterMs, 'Too many wrong passwords, try again later');
  }
  const user = password.length <= 128 ? await User.findOne({ email }) : null;
  if (!user || !(await checkPassword(password, user.passwordHash))) {
    return res.status(401).json({ error: 'Wrong email or password' });
  }
  failedLogins.release(key);
  failedLoginsPerAddress.release(req.ip);
  res.json({ token: signToken(user), user: publicUser(user) });
});

authRoutes.get('/me', requireAuth, async (req, res) => {
  const user = await User.findById(req.user.id);
  if (!user) return res.status(401).json({ error: 'Please log in' });
  res.json({ user: publicUser(user) });
});

export async function seedAdmin() {
  const { ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;
  if (!ADMIN_EMAIL || !ADMIN_PASSWORD) return;
  // The env is the source of truth for the admin account, so a changed password applies on the next start.
  await User.findOneAndUpdate(
    { email: ADMIN_EMAIL.toLowerCase() },
    { $set: { passwordHash: await hashPassword(ADMIN_PASSWORD), role: 'admin' }, $setOnInsert: { name: 'Admin' } },
    { upsert: true },
  );
}
