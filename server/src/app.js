import express from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import helmet from 'helmet';
import mongoose from 'mongoose';
import { config } from './config.js';
import { connectToDatabase } from './database.js';
import authRoutes from './routes/auth.js';
import groupRoutes from './routes/groups.js';
import { errorHandler, notFound } from './middleware/errors.js';
import { authLimiter, coarseLimiter } from './middleware/limiters.js';

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(helmet());
app.use(cors({ origin: config.clientOrigin, credentials: true }));
app.use(coarseLimiter);
app.use(express.json({ limit: '10kb' }));
app.use(cookieParser());

// Liveness: independent of the database. Readiness reports the DB state.
// Vercel forwards the original /api path to Express, so retain the /api route mounts.
app.get('/api/health', (req, res) => res.json({ status: 'ok' }));
app.get('/api/health/ready', (req, res) => {
  const ready = mongoose.connection.readyState === 1;
  res.status(ready ? 200 : 503).json({ status: ready ? 'ok' : 'unavailable' });
});

app.use(async (req, res, next) => {
  try {
    await connectToDatabase();
    next();
  } catch (error) {
    next(error);
  }
});
app.use('/api/auth', authLimiter);
app.use('/api/auth', authRoutes);
app.use('/api/groups', groupRoutes);
app.use(notFound);
app.use(errorHandler);

export default app;
