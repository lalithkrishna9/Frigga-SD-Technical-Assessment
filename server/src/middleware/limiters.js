import { rateLimit } from 'express-rate-limit';
import { MongoRateLimitStore } from './rateLimitStore.js';

const base = { standardHeaders: 'draft-7', legacyHeaders: false };
const tooMany = (message) => ({ error: message });

// Cheap in-memory first line of defence (runs before any database work).
export const coarseLimiter = rateLimit({ ...base, windowMs: 60 * 1000, limit: 300, message: tooMany('Too many requests, slow down') });

export const authLimiter = rateLimit({
  ...base, windowMs: 15 * 60 * 1000, limit: 100, store: new MongoRateLimitStore('auth'),
  message: tooMany('Too many attempts, try again later'),
});

// Per account + IP, counting only failures, so password guessing is throttled but normal logins are not.
export const loginLimiter = rateLimit({
  ...base, windowMs: 15 * 60 * 1000, limit: 10, skipSuccessfulRequests: true, store: new MongoRateLimitStore('login'),
  keyGenerator: (req) => `${req.ip}|${String(req.body?.email || '').toLowerCase().slice(0, 254)}`,
  message: tooMany('Too many failed logins, try again later'),
});

export const forgotLimiter = rateLimit({
  ...base, windowMs: 60 * 60 * 1000, limit: 5, store: new MongoRateLimitStore('forgot'),
  keyGenerator: (req) => `${req.ip}|${String(req.body?.email || '').toLowerCase().slice(0, 254)}`,
  message: tooMany('Too many reset requests, try again later'),
});

// Counts only failed joins, which blocks invite-code guessing without punishing real joins.
export const joinLimiter = rateLimit({
  ...base, windowMs: 15 * 60 * 1000, limit: 10, skipSuccessfulRequests: true, store: new MongoRateLimitStore('join'),
  message: tooMany('Too many invalid invite codes, try again later'),
});
