import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import User from '../models/User.js';
import { config, cookieOptions } from '../config.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();
const credentials = z.object({
  email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()),
  password: z.string().min(8).max(72),
});
const registration = credentials.extend({ name: z.string().trim().min(1).max(80) });

function setSession(res, user) {
  const token = jwt.sign({ sub: user.id }, config.jwtSecret, { expiresIn: '7d' });
  res.cookie('token', token, { ...cookieOptions, maxAge: 7 * 24 * 60 * 60 * 1000 });
}

router.post('/register', async (req, res) => {
  const input = registration.parse(req.body);
  if (await User.exists({ email: input.email })) return res.status(409).json({ error: 'An account with that email already exists' });
  const passwordHash = await bcrypt.hash(input.password, 12);
  const user = await User.create({ name: input.name, email: input.email, passwordHash });
  setSession(res, user);
  return res.status(201).json({ user: { id: user.id, name: user.name, email: user.email } });
});

router.post('/login', async (req, res) => {
  const input = credentials.parse(req.body);
  const user = await User.findOne({ email: input.email }).select('+passwordHash');
  if (!user || !(await bcrypt.compare(input.password, user.passwordHash))) return res.status(401).json({ error: 'Email or password is incorrect' });
  setSession(res, user);
  return res.json({ user: { id: user.id, name: user.name, email: user.email } });
});

router.post('/logout', (req, res) => {
  res.clearCookie('token', cookieOptions);
  return res.json({ message: 'Logged out' });
});

router.get('/me', requireAuth, async (req, res) => {
  const user = await User.findById(req.userId).select('name email');
  if (!user) return res.status(401).json({ error: 'Invalid or expired session' });
  return res.json({ user: { id: user.id, name: user.name, email: user.email } });
});

export default router;
