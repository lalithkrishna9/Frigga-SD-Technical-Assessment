import User from '../models/User.js';
import { setSession, verifyToken } from '../lib/session.js';

const REFRESH_AFTER_SECONDS = 24 * 60 * 60;

export async function requireAuth(req, res, next) {
  const token = req.cookies?.token;
  if (!token) return res.status(401).json({ error: 'Authentication required' });
  let payload;
  try {
    payload = verifyToken(token);
  } catch {
    return res.status(401).json({ error: 'Invalid or expired session' });
  }
  const user = await User.findById(payload.sub).select('name email tokenVersion');
  // Deleted users and tokens issued before a password change / global logout are rejected.
  if (!user || (user.tokenVersion || 0) !== (payload.v || 0)) {
    return res.status(401).json({ error: 'Invalid or expired session' });
  }
  req.userId = user.id;
  req.user = user;
  // Sliding session: re-issue a fresh cookie once the current one is a day old.
  if (Math.floor(Date.now() / 1000) - (payload.iat || 0) > REFRESH_AFTER_SECONDS) setSession(res, user);
  return next();
}
