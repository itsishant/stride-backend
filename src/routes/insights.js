import { Router } from 'express';
import { z } from 'zod';
import { DAILY_POINT_CAP } from '../domain/catalog.js';
import { badgeWall, liveStreak } from '../domain/gamification.js';
import { respond, todaysRecommendations } from '../domain/recommender.js';
import { buildReport } from '../domain/report.js';
import { dayTotals, periodRange, sumDays } from '../domain/totals.js';
import { eachDay, todayIn } from '../lib/dates.js';
import { HttpError } from '../lib/errors.js';
import { presentUser, publicName } from '../lib/present.js';
import { checkId, parse } from '../lib/validate.js';
import { Activity } from '../models/Activity.js';

const reportSchema = z.object({ days: z.enum(['7', '30', '90']).default('30').transform(Number) });

export const insightRoutes = Router();
insightRoutes.param('recommendationId', checkId);

insightRoutes.get('/progress', async (req, res) => {
  const { user } = req;
  const today = todayIn(user.timezone);
  const days = await dayTotals(user._id);
  const byDay = new Map(days.map((day) => [day.day, day]));
  const [weekFrom, weekTo] = periodRange('week', today);
  res.json({
    today,
    user: presentUser(user),
    streak: liveStreak(user.stats, today),
    longestStreak: user.stats.longestStreak,
    activeToday: byDay.has(today),
    totals: { today: sumDays(days, today, today), week: sumDays(days, weekFrom, weekTo), all: sumDays(days) },
    week: eachDay(weekFrom, weekTo).map((day) => ({ day, minutes: byDay.get(day)?.minutes ?? 0 })),
    badges: badgeWall(user.stats, sumDays(days)),
  });
});

insightRoutes.get('/recommendations', async (req, res) => {
  res.json(await todaysRecommendations(req.user, todayIn(req.user.timezone)));
});

const respondWith = (status) => async (req, res) => {
  const recommendation = await respond(req.user._id, req.params.recommendationId, status);
  if (!recommendation) throw new HttpError(404, 'That suggestion is no longer open.');
  res.json(await todaysRecommendations(req.user, todayIn(req.user.timezone)));
};

insightRoutes.post('/recommendations/:recommendationId/accept', respondWith('accepted'));
insightRoutes.post('/recommendations/:recommendationId/dismiss', respondWith('dismissed'));

insightRoutes.get('/leaderboard', async (req, res) => {
  const [from, to] = periodRange('week', todayIn(req.user.timezone));
  const rows = await Activity.aggregate([
    { $match: { day: { $gte: from, $lte: to } } },
    { $group: { _id: { user: '$user', day: '$day' }, points: { $sum: '$points' } } },
    { $group: { _id: '$_id.user', points: { $sum: { $min: ['$points', DAILY_POINT_CAP] } } } },
    { $setWindowFields: { sortBy: { points: -1, _id: 1 }, output: { place: { $sum: 1, window: { documents: ['unbounded', 'current'] } } } } },
    { $setWindowFields: { partitionBy: '$points', output: { rank: { $min: '$place' } } } },
    { $match: { $or: [{ place: { $lte: 10 } }, { _id: req.user._id }] } },
    { $sort: { place: 1 } },
    { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'user', pipeline: [{ $project: { name: 1, avatar: 1 } }] } },
    { $unwind: '$user' },
  ]);
  res.json({
    from,
    to,
    items: rows.map(({ _id, rank, points, user }) => ({
      rank,
      points,
      name: publicName(user.name),
      avatar: user.avatar,
      you: _id.equals(req.user._id),
    })),
  });
});

insightRoutes.get('/report', async (req, res) => {
  const { days } = parse(reportSchema, req.query);
  res.json(await buildReport(req.user, days));
});
