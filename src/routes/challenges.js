import { Router } from 'express';
import { challengeName, challengeProgress, challengesFor } from '../domain/challenges.js';
import { refreshProgress } from '../domain/progress.js';
import { dayTotals } from '../domain/totals.js';
import { addDays, diffDays, todayIn } from '../lib/dates.js';
import { HttpError } from '../lib/errors.js';
import { publicName } from '../lib/present.js';
import { Participation } from '../models/Participation.js';

const load = async (user) => {
  const today = todayIn(user.timezone);
  const days = await dayTotals(user._id, addDays(today, -40));
  return { today, days, challenges: challengesFor(days, today) };
};

const pick = async (req) => {
  const { days, challenges } = await load(req.user);
  const challenge = challenges.find(({ id }) => id === req.params.id);
  if (!challenge) throw new HttpError(404, 'That challenge does not exist.');
  return { challenge, days };
};

export const challengeRoutes = Router();

challengeRoutes.get('/', async (req, res) => {
  const { today, days, challenges } = await load(req.user);
  const [mine, counts] = await Promise.all([
    Participation.find({ user: req.user._id }).sort({ endDay: -1, _id: -1 }).lean(),
    Participation.aggregate([
      { $match: { $or: challenges.map(({ id, startDay }) => ({ challenge: id, startDay })) } },
      { $group: { _id: '$challenge', people: { $sum: 1 } } },
    ]),
  ]);
  const people = new Map(counts.map((row) => [row._id, row.people]));
  const items = challenges.map((challenge) => {
    const entry = mine.find((row) => row.challenge === challenge.id && row.startDay === challenge.startDay);
    const target = entry?.target ?? challenge.target;
    return {
      ...challenge,
      target,
      ...(entry && challenge.personal && { detail: `Your target is ${target} active minutes this week, set from your recent average.` }),
      joined: Boolean(entry),
      completed: Boolean(entry?.completedAt),
      progress: challengeProgress({ challenge: challenge.id, startDay: challenge.startDay, endDay: challenge.endDay }, days),
      people: people.get(challenge.id) ?? 0,
      daysLeft: diffDays(today, challenge.endDay) + 1,
    };
  });
  const history = mine
    .filter((entry) => entry.completedAt)
    .slice(0, 12)
    .map(({ _id, challenge, startDay, endDay, points, completedAt }) => ({
      _id,
      name: challengeName(challenge),
      startDay,
      endDay,
      points,
      completedAt,
    }));
  res.json({ items, history });
});

challengeRoutes.post('/:id/join', async (req, res) => {
  const { challenge } = await pick(req);
  const { id, startDay, endDay, target, points } = challenge;
  await Participation.create({ user: req.user._id, challenge: id, startDay, endDay, target, points }).catch((error) => {
    throw error.code === 11000 ? new HttpError(409, 'You already joined this challenge.') : error;
  });
  res.status(201).json({ rewards: await refreshProgress(req.user._id) });
});

challengeRoutes.delete('/:id/join', async (req, res) => {
  const { challenge } = await pick(req);
  const filter = { user: req.user._id, challenge: challenge.id, startDay: challenge.startDay };
  const { deletedCount } = await Participation.deleteOne({ ...filter, completedAt: null });
  if (!deletedCount) {
    throw (await Participation.exists(filter))
      ? new HttpError(409, 'You finished this challenge, so it stays on your record.')
      : new HttpError(404, 'You have not joined this challenge.');
  }
  res.status(204).end();
});

challengeRoutes.get('/:id/standings', async (req, res) => {
  const { challenge } = await pick(req);
  if (challenge.personal) throw new HttpError(404, 'This challenge is just for you.');
  const rows = await Participation.find({ challenge: challenge.id, startDay: challenge.startDay })
    .sort({ progress: -1, completedAt: 1, _id: 1 })
    .limit(10)
    .populate('user', 'name avatar')
    .lean();
  res.json({
    items: rows
      .filter((row) => row.user)
      .map((row, index) => ({
        rank: index + 1,
        name: publicName(row.user.name),
        avatar: row.user.avatar,
        progress: row.progress,
        you: row.user._id.equals(req.user._id),
      })),
  });
});
