import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { rateLimit, ipKeyGenerator } from 'express-rate-limit';
import { z } from 'zod';
import { isTimezone } from '../lib/dates.js';
import { HttpError } from '../lib/errors.js';
import { presentUser } from '../lib/present.js';
import { parse } from '../lib/validate.js';
import { endSession, startSession } from '../middleware/session.js';
import { User } from '../models/User.js';

export const BCRYPT_ROUNDS = 11;
const decoyHash = bcrypt.hashSync('decoy-password', BCRYPT_ROUNDS);

export const nameField = z.string('Enter your name.').trim().min(2, 'Use at least 2 characters.').max(50, 'Keep it under 50 characters.');
export const timezoneField = z.string().refine(isTimezone, 'Unknown timezone.');
export const passwordField = z
  .string('Enter a password.')
  .min(8, 'Use at least 8 characters.')
  .refine((value) => Buffer.byteLength(value) <= 72, 'Use a shorter password.');
const emailField = z
  .string('Enter your email.')
  .trim()
  .toLowerCase()
  .max(254, 'That email is too long.')
  .pipe(z.email('Enter a valid email address.'));

const registerSchema = z.object({
  name: nameField,
  email: emailField,
  password: passwordField,
  timezone: timezoneField.optional(),
});
const loginSchema = z.object({
  email: emailField,
  password: z.string('Enter your password.').min(1, 'Enter your password.').max(200, 'Email or password is wrong.'),
});

const limiter = (options) =>
  rateLimit({
    windowMs: 15 * 60 * 1000,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (req, res) => res.status(429).json({ message: 'Too many attempts. Wait 15 minutes and try again.' }),
    ...options,
  });

const emailOf = (req) => String(req.body?.email ?? '').trim().toLowerCase().slice(0, 254);

export const authRoutes = ({ loginLimit, emailLimit, registerLimit }) => {
  const router = Router();
  const limitLogin = [
    limiter({ limit: loginLimit, skipSuccessfulRequests: true, keyGenerator: (req) => `${ipKeyGenerator(req.ip)}|${emailOf(req)}` }),
    limiter({ limit: emailLimit, skipSuccessfulRequests: true, keyGenerator: emailOf }),
  ];

  router.post('/register', limiter({ limit: registerLimit }), async (req, res) => {
    const { password, ...details } = parse(registerSchema, req.body);
    const taken = 'That email already has an account. Log in instead.';
    if (await User.exists({ email: details.email })) throw new HttpError(409, taken, { email: taken });
    const user = await User.create({ ...details, passwordHash: await bcrypt.hash(password, BCRYPT_ROUNDS) }).catch((error) => {
      throw error.code === 11000 ? new HttpError(409, taken, { email: taken }) : error;
    });
    startSession(res, user);
    res.status(201).json({ user: presentUser(user) });
  });

  router.post('/login', limitLogin, async (req, res) => {
    const { email, password } = parse(loginSchema, req.body);
    const user = await User.findOne({ email }).select('+passwordHash');
    const matches = await bcrypt.compare(password, user?.passwordHash ?? decoyHash);
    if (!user || !matches) throw new HttpError(401, 'Email or password is wrong.');
    startSession(res, user);
    res.json({ user: presentUser(user) });
  });

  router.post('/logout', (req, res) => {
    endSession(res);
    res.status(204).end();
  });

  return router;
};
