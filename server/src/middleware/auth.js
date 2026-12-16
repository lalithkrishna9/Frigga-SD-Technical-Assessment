import jwt from 'jsonwebtoken';
import { config } from '../config.js';

export function requireAuth(req, res, next) {
  const token = req.cookies?.token;
  if (!token) return res.status(401).json({ error: 'Authentication required' });
  try {
    req.userId = jwt.verify(token, config.jwtSecret).sub;
    return next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired session' });
  }
}
