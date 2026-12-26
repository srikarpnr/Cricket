import crypto from 'node:crypto';
import { promisify } from 'node:util';
import jwt from 'jsonwebtoken';
import { User } from './db.js';

const scrypt = promisify(crypto.scrypt);

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = await scrypt(password, salt, 64);
  return `${salt}:${hash.toString('hex')}`;
}

export async function checkPassword(password, stored) {
  const [salt, hex] = String(stored ?? '').split(':');
  if (!salt || !hex) return false;
  const expected = Buffer.from(hex, 'hex');
  const actual = await scrypt(String(password ?? ''), salt, expected.length);
  return crypto.timingSafeEqual(actual, expected);
}

export function signToken(user) {
  return jwt.sign({ sub: String(user._id), role: user.role, name: user.name }, process.env.JWT_SECRET, { expiresIn: '7d' });
}

// Returns null for a missing, expired or forged token.
export function verifyToken(token) {
  try {
    const claims = jwt.verify(token ?? '', process.env.JWT_SECRET);
    return { id: claims.sub, role: claims.role, name: claims.name };
  } catch {
    return null;
  }
}

const bearer = (req) => req.get('authorization')?.replace(/^Bearer\s+/i, '');

export function requireAuth(req, res, next) {
  req.user = verifyToken(bearer(req));
  if (!req.user) return res.status(401).json({ error: 'Please log in' });
  next();
}

export function optionalAuth(req, res, next) {
  req.user = verifyToken(bearer(req));
  next();
}

// Roles are read from the database on every privileged call, not from the token, so a demoted
// admin loses access at once instead of when the token expires.
export function requireRole(role) {
  return async (req, res, next) => {
    const claims = verifyToken(bearer(req));
    if (!claims) return res.status(401).json({ error: 'Please log in' });
    const user = await User.findById(claims.id).select('role name').lean();
    if (!user) return res.status(401).json({ error: 'Please log in' });
    if (user.role !== role) return res.status(403).json({ error: 'Admins only' });
    req.user = { id: claims.id, role: user.role, name: user.name };
    next();
  };
}

export function publicUser(user) {
  return { id: String(user._id), email: user.email, name: user.name, role: user.role };
}
