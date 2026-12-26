import { Router } from 'express';
import { User } from '../db.js';
import { checkPassword, hashPassword, publicUser, requireAuth, signToken } from '../auth.js';

export const authRoutes = Router();

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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
  const user = await User.findOne({ email });
  if (!user || !(await checkPassword(req.body?.password, user.passwordHash))) {
    return res.status(401).json({ error: 'Wrong email or password' });
  }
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
