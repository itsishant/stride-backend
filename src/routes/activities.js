import { Router } from 'express';
import { z } from 'zod';
import { ACTIVITY_TYPES, INTENSITIES, TYPE_IDS, caloriesFor, pointsFor } from '../domain/catalog.js';
import { refreshProgress } from '../domain/progress.js';
import { syncCompletion } from '../domain/recommender.js';
import { addDays, isDay, todayIn } from '../lib/dates.js';
import { HttpError } from '../lib/errors.js';
import { checkId, parse } from '../lib/validate.js';
import { Activity } from '../models/Activity.js';

const BACKDATE_DAYS = 30;
const MINUTES_IN_DAY = 1440;
const MAX_REPS_PER_MINUTE = 120;

const activitySchema = z
  .object({
    type: z.enum(TYPE_IDS, 'Pick an activity.'),
    intensity: z.enum(INTENSITIES, 'Pick an intensity.'),
    minutes: z.number('Enter the minutes.').int('Use whole minutes.').min(1, 'Enter 1 to 600 minutes.').max(600, 'Enter 1 to 600 minutes.'),
    distanceKm: z.number('Enter a distance.').min(0, 'Distance cannot be negative.').max(500, 'Enter up to 500 km.').default(0),
    steps: z.number('Enter your steps.').int('Use whole steps.').min(0, 'Steps cannot be negative.').max(100000, 'Enter up to 100,000 steps.').default(0),
    reps: z.number('Enter your reps.').int('Use whole reps.').min(0, 'Reps cannot be negative.').max(1000, 'Enter up to 1,000 reps.').optional(),
    day: z.string('Pick a date.').refine(isDay, 'Pick a valid date.'),
    note: z.string().trim().max(200, 'Keep the note under 200 characters.').default(''),
  })
  .transform((activity) => ({
    ...activity,
    distanceKm: ACTIVITY_TYPES[activity.type].topSpeed ? Math.round(activity.distanceKm * 100) / 100 : 0,
    steps: ACTIVITY_TYPES[activity.type].steps ? activity.steps : 0,
  }))
  .refine(({ type, minutes, distanceKm }) => distanceKm <= (ACTIVITY_TYPES[type].topSpeed * minutes) / 60, {
    path: ['distanceKm'],
    message: 'That distance is too far for the time. Check both.',
  });

const listSchema = z.object({
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(12),
  type: z.enum(TYPE_IDS).optional(),
});

const fail = (field, message) => {
  throw new HttpError(400, message, { [field]: message });
};

const prepare = (user, body, existing) => {
  const details = parse(activitySchema, body);
  const today = todayIn(user.timezone);
  if (details.day !== existing?.day) {
    if (details.day > today) fail('day', 'Pick today or an earlier date.');
    if (details.day < addDays(today, -BACKDATE_DAYS)) fail('day', `You can log up to ${BACKDATE_DAYS} days back.`);
  }
  const reps = ACTIVITY_TYPES[details.type].reps ? (details.reps ?? existing?.reps ?? 0) : 0;
  if (reps > details.minutes * MAX_REPS_PER_MINUTE) fail('minutes', 'That is too many reps for the time.');
  return {
    ...details,
    reps,
    calories: caloriesFor(details.type, details.intensity, details.minutes, user.weightKg),
    points: pointsFor(details.intensity, details.minutes, reps),
  };
};

const keepWithinDay = async (activity, undo) => {
  const [total] = await Activity.aggregate([
    { $match: { user: activity.user, day: activity.day } },
    { $group: { _id: null, minutes: { $sum: '$minutes' } } },
  ]);
  if (total.minutes <= MINUTES_IN_DAY) return;
  await undo();
  fail('minutes', 'That adds up to more than 24 hours in one day.');
};

const find = async (req) => {
  const activity = await Activity.findOne({ _id: req.params.id, user: req.user._id });
  if (!activity) throw new HttpError(404, 'That activity no longer exists.');
  return activity;
};

const queues = new Map();

const inTurn = (handler) => async (req, res) => {
  const key = String(req.user._id);
  const run = (queues.get(key) ?? Promise.resolve()).then(() => handler(req, res));
  const settled = run.catch(() => {});
  queues.set(key, settled);
  await settled;
  if (queues.get(key) === settled) queues.delete(key);
  return run;
};

export const activityRoutes = Router();
activityRoutes.param('id', checkId);

activityRoutes.get('/', async (req, res) => {
  const { page, limit, type } = parse(listSchema, req.query);
  const filter = { user: req.user._id, ...(type && { type }) };
  const [items, total] = await Promise.all([
    Activity.find(filter).sort({ day: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).select('-user -__v').lean(),
    Activity.countDocuments(filter),
  ]);
  res.json({ items, total, page, pages: Math.max(1, Math.ceil(total / limit)) });
});

activityRoutes.post('/', inTurn(async (req, res) => {
  const details = prepare(req.user, req.body);
  const activity = await Activity.create({ ...details, user: req.user._id });
  await keepWithinDay(activity, () => activity.deleteOne());
  const recommendationDone = await syncCompletion(req.user._id, activity.day, activity.type);
  const rewards = await refreshProgress(req.user._id);
  res.status(201).json({ activity, rewards: { ...rewards, recommendationDone } });
}));

activityRoutes.put('/:id', inTurn(async (req, res) => {
  const activity = await find(req);
  const before = activity.toObject();
  activity.set(prepare(req.user, req.body, activity));
  await activity.save();
  await keepWithinDay(activity, () => Activity.replaceOne({ _id: before._id }, before));
  await syncCompletion(req.user._id, before.day, before.type);
  await syncCompletion(req.user._id, activity.day, activity.type);
  res.json({ activity, rewards: await refreshProgress(req.user._id) });
}));

activityRoutes.delete('/:id', inTurn(async (req, res) => {
  const activity = await find(req);
  await activity.deleteOne();
  await syncCompletion(req.user._id, activity.day, activity.type);
  await refreshProgress(req.user._id);
  res.status(204).end();
}));
