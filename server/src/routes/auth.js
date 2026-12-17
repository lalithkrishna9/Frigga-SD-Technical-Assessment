import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import User from '../models/User.js';
import { config, cookieOptions } from '../config.js';
import { requireAuth } from '../middleware/auth.js';
import { forgotLimiter, loginLimiter } from '../middleware/limiters.js';
import { setSession } from '../lib/session.js';
import { sendMail } from '../lib/mailer.js';

const router = Router();
const BCRYPT_ROUNDS = 12;

// bcrypt only uses the first 72 BYTES, so enforce the limit in bytes, not characters.
const password = z.string().min(8).max(72 * 4)
  .refine((value) => Buffer.byteLength(value, 'utf8') <= 72, 'Password must be at most 72 bytes');
const credentials = z.object({
  email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()),
  password,
});
const registration = credentials.extend({ name: z.string().trim().min(1).max(80) });
const changePassword = z.object({ currentPassword: z.string().min(1).max(288), newPassword: password });
const forgot = z.object({ email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()) });
const reset = z.object({ token: z.string().regex(/^[a-f0-9]{64}$/i), password });

const publicUser = (user) => ({ id: user.id, name: user.name, email: user.email });
const hashToken = (token) => createHash('sha256').update(token).digest('hex');

// Compared against when the account does not exist so both paths cost the same time.
let dummyHash;
const getDummyHash = () => (dummyHash ||= bcrypt.hash('not-a-real-password', BCRYPT_ROUNDS));

router.post('/register', async (req, res) => {
  const input = registration.parse(req.body);
  if (await User.exists({ email: input.email })) return res.status(409).json({ error: 'An account with that email already exists' });
  const passwordHash = await bcrypt.hash(input.password, BCRYPT_ROUNDS);
  const user = await User.create({ name: input.name, email: input.email, passwordHash });
  setSession(res, user);
  return res.status(201).json({ user: publicUser(user) });
});

router.post('/login', loginLimiter, async (req, res) => {
  const input = credentials.parse(req.body);
  const user = await User.findOne({ email: input.email }).select('+passwordHash');
  const valid = await bcrypt.compare(input.password, user ? user.passwordHash : await getDummyHash());
  if (!user || !valid) return res.status(401).json({ error: 'Email or password is incorrect' });
  setSession(res, user);
  return res.json({ user: publicUser(user) });
});

router.post('/logout', (req, res) => {
  res.clearCookie('token', cookieOptions);
  return res.json({ message: 'Logged out' });
});

// Revokes every session on every device (including this one).
router.post('/logout-all', requireAuth, async (req, res) => {
  await User.updateOne({ _id: req.userId }, { $inc: { tokenVersion: 1 } });
  res.clearCookie('token', cookieOptions);
  return res.json({ message: 'Logged out everywhere' });
});

router.get('/me', requireAuth, (req, res) => res.json({ user: publicUser(req.user) }));

router.post('/password', requireAuth, async (req, res) => {
  const input = changePassword.parse(req.body);
  const user = await User.findById(req.userId).select('+passwordHash');
  if (!user || !(await bcrypt.compare(input.currentPassword, user.passwordHash))) {
    return res.status(403).json({ error: 'Current password is incorrect' });
  }
  user.passwordHash = await bcrypt.hash(input.newPassword, BCRYPT_ROUNDS);
  user.tokenVersion = (user.tokenVersion || 0) + 1; // signs out all other sessions
  await user.save();
  setSession(res, user);
  return res.json({ message: 'Password updated' });
});

router.post('/forgot-password', forgotLimiter, async (req, res) => {
  const { email } = forgot.parse(req.body);
  const user = await User.findOne({ email });
  if (user) {
    const token = randomBytes(32).toString('hex');
    await User.updateOne({ _id: user._id }, { $set: { passwordReset: { tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 60 * 60 * 1000) } } });
    try {
      await sendMail({
        to: user.email,
        subject: 'Reset your TaskMaster password',
        text: `Use this link within one hour to choose a new password:\n\n${config.clientOrigin}/#reset=${token}\n\nIf you did not ask for this, you can ignore this email.`,
      });
    } catch (error) {
      console.error('Could not send reset email:', error.message);
    }
  }
  // Same answer whether or not the account exists.
  return res.json({ message: 'If that email has an account, a reset link is on its way.' });
});

router.post('/reset-password', async (req, res) => {
  const input = reset.parse(req.body);
  const user = await User.findOne({
    'passwordReset.tokenHash': hashToken(input.token),
    'passwordReset.expiresAt': { $gt: new Date() },
  });
  if (!user) return res.status(400).json({ error: 'This reset link is invalid or has expired' });
  user.passwordHash = await bcrypt.hash(input.password, BCRYPT_ROUNDS);
  user.tokenVersion = (user.tokenVersion || 0) + 1;
  user.passwordReset = undefined;
  await user.save();
  setSession(res, user);
  return res.json({ user: publicUser(user) });
});

export default router;
