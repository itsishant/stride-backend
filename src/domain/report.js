import { addDays, diffDays, eachDay, todayIn } from '../lib/dates.js';
import { Activity } from '../models/Activity.js';
import { Participation } from '../models/Participation.js';
import { Recommendation } from '../models/Recommendation.js';
import { dayTotals, sumDays } from './totals.js';

const TARGET_DAYS_PER_WEEK = 5;
const percent = (part, whole) => (whole > 0 ? Math.round((part / whole) * 100) : 0);

const spanOf = (user, firstActive, from, today) => {
  const joined = todayIn(user.timezone, user.createdAt);
  const first = firstActive && firstActive < joined ? firstActive : joined;
  return diffDays(first > from ? first : from, today) + 1;
};

const paceOf = ({ minutes, sessions, activeDays }, span) => {
  const weeks = Math.max(span, 7) / 7;
  return {
    weeklyMinutes: minutes / weeks,
    weeklySessions: sessions / weeks,
    consistency: Math.min(100, (activeDays / (weeks * TARGET_DAYS_PER_WEEK)) * 100),
  };
};

const roundPace = ({ weeklyMinutes, weeklySessions, consistency }) => ({
  weeklyMinutes: Math.round(weeklyMinutes),
  weeklySessions: Math.round(weeklySessions * 10) / 10,
  consistency: Math.round(consistency),
});

const outcomes = async (match) => {
  const rows = await Recommendation.aggregate([{ $match: match }, { $group: { _id: '$status', count: { $sum: 1 } } }]);
  const count = Object.fromEntries(rows.map((row) => [row._id, row.count]));
  const completed = count.completed ?? 0;
  const accepted = (count.accepted ?? 0) + completed;
  const offered = accepted + (count.offered ?? 0) + (count.dismissed ?? 0);
  return { offered, accepted, completed, acceptRate: percent(accepted, offered), completeRate: percent(completed, offered) };
};

const community = async (previousFrom, from, today) => {
  const inRange = (value) => ({ $sum: { $cond: [{ $gte: ['$_id.day', from] }, value, 0] } });
  const [members, recommendations] = await Promise.all([
    Activity.aggregate([
      { $match: { day: { $gte: previousFrom, $lte: today } } },
      { $group: { _id: { user: '$user', day: '$day' }, minutes: { $sum: '$minutes' }, sessions: { $sum: 1 } } },
      {
        $group: {
          _id: '$_id.user',
          firstActive: { $min: '$_id.day' },
          activeDays: inRange(1),
          minutes: inRange('$minutes'),
          sessions: inRange('$sessions'),
        },
      },
      { $match: { activeDays: { $gt: 0 } } },
      { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'user', pipeline: [{ $project: { timezone: 1, createdAt: 1 } }] } },
      { $unwind: '$user' },
    ]),
    outcomes({ day: { $gte: from, $lte: today } }),
  ]);
  const paces = members.map((member) => paceOf(member, spanOf(member.user, member.firstActive, from, today)));
  const mean = (key) => paces.reduce((sum, pace) => sum + pace[key], 0) / Math.max(1, paces.length);
  return {
    people: members.length,
    ...roundPace({ weeklyMinutes: mean('weeklyMinutes'), weeklySessions: mean('weeklySessions'), consistency: mean('consistency') }),
    completeRate: recommendations.completeRate,
  };
};

export const buildReport = async (user, days) => {
  const today = todayIn(user.timezone);
  const from = addDays(today, 1 - days);
  const previousFrom = addDays(from, -days);
  const [totals, byType, recommendations, joined, everyone] = await Promise.all([
    dayTotals(user._id, previousFrom),
    Activity.aggregate([
      { $match: { user: user._id, day: { $gte: from, $lte: today } } },
      { $group: { _id: '$type', minutes: { $sum: '$minutes' }, sessions: { $sum: 1 } } },
      { $sort: { minutes: -1, _id: 1 } },
      { $project: { _id: 0, type: '$_id', minutes: 1, sessions: 1 } },
    ]),
    outcomes({ user: user._id, day: { $gte: from, $lte: today } }),
    Participation.find({ user: user._id, startDay: { $lte: today }, endDay: { $gte: from } }).lean(),
    community(previousFrom, from, today),
  ]);

  const current = sumDays(totals, from, today);
  const previous = sumDays(totals, previousFrom, addDays(from, -1));
  const span = spanOf(user, totals[0]?.day, from, today);
  const { consistency, ...pace } = roundPace(paceOf(current, span));
  const byDay = new Map(totals.map((day) => [day.day, day]));
  const daily = eachDay(from, today).map((day) => ({
    day,
    minutes: byDay.get(day)?.minutes ?? 0,
    calories: byDay.get(day)?.calories ?? 0,
  }));
  const step = days > 30 ? 7 : 1;
  const series = [];
  for (let end = daily.length; end > 0; end -= step) {
    const slice = daily.slice(Math.max(0, end - step), end);
    series.unshift({
      from: slice[0].day,
      to: slice.at(-1).day,
      minutes: slice.reduce((sum, item) => sum + item.minutes, 0),
      calories: slice.reduce((sum, item) => sum + item.calories, 0),
    });
  }

  return {
    days,
    from,
    to: today,
    current,
    previous,
    series,
    byType,
    consistency,
    engagement: {
      activeDays: current.activeDays,
      span,
      ...pace,
      challengesJoined: joined.length,
      challengesCompleted: joined.filter((entry) => entry.completedAt).length,
    },
    recommendations,
    community: everyone,
  };
};
