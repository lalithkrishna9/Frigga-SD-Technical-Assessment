import jwt from 'jsonwebtoken';
import { config, cookieOptions } from '../config.js';

const SESSION_DAYS = 7;

export function signToken(user) {
  return jwt.sign({ sub: user.id, v: user.tokenVersion || 0 }, config.jwtSecret, {
    algorithm: 'HS256',
    expiresIn: `${SESSION_DAYS}d`,
  });
}

export function verifyToken(token) {
  return jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] });
}

export function setSession(res, user) {
  res.cookie('token', signToken(user), { ...cookieOptions, maxAge: SESSION_DAYS * 24 * 60 * 60 * 1000 });
}
