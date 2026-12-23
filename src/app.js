import compression from 'compression';
import cookieParser from 'cookie-parser';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import mongoose from 'mongoose';
import { config } from './config.js';
import { HttpError } from './lib/errors.js';
import { requireUser } from './middleware/session.js';
import { activityRoutes } from './routes/activities.js';
import { authRoutes } from './routes/auth.js';
import { challengeRoutes } from './routes/challenges.js';
import { goalRoutes } from './routes/goals.js';
import { insightRoutes } from './routes/insights.js';
import { meRoutes } from './routes/me.js';

export const createApp = ({ loginLimit = 10, emailLimit = 50, registerLimit = 100, userLimit = 300 } = {}) => {
  const app = express();
  app.set('trust proxy', config.TRUST_PROXY);
  app.use(helmet());
  app.use(compression());
  app.use(express.json({ limit: '20kb' }));
  app.use(cookieParser());
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  app.get('/api/health', (req, res) => {
    const connected = mongoose.connection.readyState === 1;
    res.status(connected ? 200 : 503).json({ status: connected ? 'ok' : 'starting' });
  });
  app.use('/api/auth', authRoutes({ loginLimit, emailLimit, registerLimit }));

  app.use('/api', requireUser, rateLimit({
    windowMs: 60 * 1000,
    limit: userLimit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: (req) => req.user.id,
    handler: (req, res) => res.status(429).json({ message: 'You are going too fast. Wait a minute and try again.' }),
  }));
  app.use('/api/me', meRoutes);
  app.use('/api/activities', activityRoutes);
  app.use('/api/goals', goalRoutes);
  app.use('/api/challenges', challengeRoutes);
  app.use('/api', insightRoutes);

  app.use(() => {
    throw new HttpError(404, 'Not found.');
  });

  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error instanceof HttpError) return res.status(error.status).json({ message: error.message, fields: error.fields });
    if (error.type === 'entity.parse.failed') return res.status(400).json({ message: 'The request body is not valid JSON.' });
    if (error.type === 'entity.too.large') return res.status(413).json({ message: 'The request is too large.' });
    if (error.status >= 400 && error.status < 500) return res.status(error.status).json({ message: 'The request could not be read.' });
    console.error(error);
    return res.status(500).json({ message: 'Something broke on our side. Try again in a moment.' });
  });

  return app;
};
