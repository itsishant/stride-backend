import { Router } from 'express';
import { z } from 'zod';
import { dayTotals, periodRange, sumDays } from '../domain/totals.js';
import { todayIn } from '../lib/dates.js';
import { HttpError } from '../lib/errors.js';
import { checkId, parse } from '../lib/validate.js';
import { GOAL_METRICS, GOAL_PERIODS, Goal } from '../models/Goal.js';

const targetField = z.number('Enter a target.').min(1, 'Enter a target of at least 1.').max(1000000, 'That target is too high.');
const goalSchema = z.object({
  metric: z.enum(GOAL_METRICS, 'Pick what to track.'),
  period: z.enum(GOAL_PERIODS, 'Pick daily or weekly.'),
  target: targetField,
});

const withProgress = async (user, goals) => {
  const today = todayIn(user.timezone);
  const days = await dayTotals(user._id, periodRange('week', today)[0]);
  return goals.map(({ _id, metric, period, target }) => {
    const value = sumDays(days, ...periodRange(period, today))[metric];
    return { _id, metric, period, target, value, done: value >= target };
  });
};

const missing = () => new HttpError(404, 'That goal no longer exists.');

export const goalRoutes = Router();
goalRoutes.param('id', checkId);

goalRoutes.get('/', async (req, res) => {
  const goals = await Goal.find({ user: req.user._id }).sort({ _id: 1 }).lean();
  res.json({ items: await withProgress(req.user, goals) });
});

goalRoutes.post('/', async (req, res) => {
  const details = parse(goalSchema, req.body);
  const goal = await Goal.create({ ...details, user: req.user._id }).catch((error) => {
    if (error.code !== 11000) throw error;
    throw new HttpError(409, 'You already have this goal. Edit its target instead.', { metric: 'You already have this goal.' });
  });
  const [item] = await withProgress(req.user, [goal]);
  res.status(201).json({ goal: item });
});

goalRoutes.patch('/:id', async (req, res) => {
  const { target } = parse(z.object({ target: targetField }), req.body);
  const goal = await Goal.findOneAndUpdate({ _id: req.params.id, user: req.user._id }, { $set: { target } }, { returnDocument: 'after' });
  if (!goal) throw missing();
  const [item] = await withProgress(req.user, [goal]);
  res.json({ goal: item });
});

goalRoutes.delete('/:id', async (req, res) => {
  const { deletedCount } = await Goal.deleteOne({ _id: req.params.id, user: req.user._id });
  if (!deletedCount) throw missing();
  res.status(204).end();
});
