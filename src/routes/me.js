import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { z } from 'zod';
import { AVATARS, EXPERIENCE, FOCUSES, TYPE_IDS } from '../domain/catalog.js';
import { HttpError } from '../lib/errors.js';
import { presentUser } from '../lib/present.js';
import { parse } from '../lib/validate.js';
import { endSession, startSession } from '../middleware/session.js';
import { Activity } from '../models/Activity.js';
import { Goal } from '../models/Goal.js';
import { Participation } from '../models/Participation.js';
import { Recommendation } from '../models/Recommendation.js';
import { User } from '../models/User.js';
import { BCRYPT_ROUNDS, nameField, passwordField, timezoneField } from './auth.js';

const profileSchema = z
  .object({
    name: nameField,
    avatar: z.enum(AVATARS, 'Pick an avatar.'),
    timezone: timezoneField,
    experience: z.enum(EXPERIENCE, 'Pick your experience.'),
    focus: z.enum(FOCUSES, 'Pick a focus.'),
    weightKg: z.number('Enter your weight.').min(25, 'Enter a weight from 25 to 300 kg.').max(300, 'Enter a weight from 25 to 300 kg.'),
    likes: z.array(z.enum(TYPE_IDS, 'Pick activities from the list.'), 'Pick activities from the list.').max(TYPE_IDS.length).transform((likes) => [...new Set(likes)]),
    onboarded: z.literal(true, 'Onboarding can only be marked as done.'),
  })
  .partial();
const passwordSchema = z.object({ currentPassword: z.string('Enter your current password.').max(200), newPassword: passwordField });
const deleteSchema = z.object({ password: z.string('Enter your password.').max(200) });

const confirmPassword = async (userId, password, field) => {
  const { passwordHash } = await User.findById(userId).select('+passwordHash');
  if (!(await bcrypt.compare(password, passwordHash))) {
    throw new HttpError(400, 'That password is wrong.', { [field]: 'That password is wrong.' });
  }
};

export const meRoutes = Router();

meRoutes.get('/', (req, res) => res.json({ user: presentUser(req.user) }));

meRoutes.patch('/', async (req, res) => {
  const changes = parse(profileSchema, req.body);
  const user = await User.findByIdAndUpdate(req.user._id, { $set: changes }, { returnDocument: 'after', runValidators: true });
  res.json({ user: presentUser(user) });
});

meRoutes.put('/password', async (req, res) => {
  const { currentPassword, newPassword } = parse(passwordSchema, req.body);
  await confirmPassword(req.user._id, currentPassword, 'currentPassword');
  const user = await User.findByIdAndUpdate(
    req.user._id,
    { $set: { passwordHash: await bcrypt.hash(newPassword, BCRYPT_ROUNDS) }, $inc: { tokenVersion: 1 } },
    { returnDocument: 'after' },
  );
  startSession(res, user);
  res.status(204).end();
});

meRoutes.delete('/', async (req, res) => {
  const { password } = parse(deleteSchema, req.body);
  await confirmPassword(req.user._id, password, 'password');
  const owned = { user: req.user._id };
  await Promise.all([Activity, Goal, Participation, Recommendation].map((Model) => Model.deleteMany(owned)));
  await User.deleteOne({ _id: req.user._id });
  endSession(res);
  res.status(204).end();
});
