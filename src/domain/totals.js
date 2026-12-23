import { Activity } from '../models/Activity.js';
import { addDays, monthEnd, monthStart, weekStart } from '../lib/dates.js';
import { DAILY_POINT_CAP } from './catalog.js';

export const dayTotals = (user, from) =>
  Activity.aggregate([
    { $match: { user, ...(from && { day: { $gte: from } }) } },
    {
      $group: {
        _id: '$day',
        minutes: { $sum: '$minutes' },
        sessions: { $sum: 1 },
        distanceKm: { $sum: '$distanceKm' },
        calories: { $sum: '$calories' },
        steps: { $sum: '$steps' },
        points: { $sum: '$points' },
        longest: { $max: '$minutes' },
        types: { $addToSet: '$type' },
        hardMinutes: { $sum: { $cond: [{ $eq: ['$intensity', 'hard'] }, '$minutes', 0] } },
      },
    },
    { $sort: { _id: 1 } },
    { $addFields: { day: '$_id', points: { $min: ['$points', DAILY_POINT_CAP] } } },
    { $project: { _id: 0 } },
  ]);

const round = (value) => Math.round(value * 100) / 100;

export const sumDays = (days, from = '', to = '9999') => {
  const total = { minutes: 0, sessions: 0, distanceKm: 0, calories: 0, steps: 0, points: 0, activeDays: 0, longest: 0 };
  const types = new Set();
  for (const day of days) {
    if (day.day < from || day.day > to) continue;
    for (const key of ['minutes', 'sessions', 'distanceKm', 'calories', 'steps', 'points']) total[key] += day[key];
    total.activeDays += 1;
    total.longest = Math.max(total.longest, day.longest);
    day.types.forEach((type) => types.add(type));
  }
  return { ...total, distanceKm: round(total.distanceKm), types: types.size };
};

export const periodRange = (period, today) => {
  if (period === 'day') return [today, today];
  if (period === 'month') return [monthStart(today), monthEnd(today)];
  const start = weekStart(today);
  return [start, addDays(start, 6)];
};
