import { addDays } from '../lib/dates.js';
import { periodRange, sumDays } from './totals.js';

export const CHALLENGES = [
  { id: 'move-150', name: 'Move 150', detail: 'Reach 150 active minutes this week', period: 'week', metric: 'minutes', unit: 'min', target: 150, points: 100 },
  { id: 'five-day-week', name: 'Five-day week', detail: 'Be active on 5 different days', period: 'week', metric: 'activeDays', unit: 'days', target: 5, points: 100 },
  { id: 'mix-it-up', name: 'Mix it up', detail: 'Try 3 different activities this week', period: 'week', metric: 'types', unit: 'types', target: 3, points: 80 },
  { id: 'twenty-k', name: '20 km week', detail: 'Walk, run, ride or swim 20 km', period: 'week', metric: 'distanceKm', unit: 'km', target: 20, points: 120 },
  { id: 'twenty-days', name: 'Twenty active days', detail: 'Be active on 20 days this month', period: 'month', metric: 'activeDays', unit: 'days', target: 20, points: 400 },
];

const personalChallenge = (days, weekStartDay) => {
  const recent = sumDays(days, addDays(weekStartDay, -28), addDays(weekStartDay, -1));
  const baseline = recent.minutes / 4;
  const target = Math.min(600, Math.max(60, Math.ceil((baseline * 1.15) / 5) * 5));
  return {
    id: 'personal-stretch',
    name: 'Your stretch week',
    detail:
      recent.minutes > 0
        ? `You average ${Math.round(baseline)} minutes a week. Beat it with ${target}.`
        : `Start with ${target} active minutes this week. The target adapts as you log.`,
    period: 'week',
    metric: 'minutes',
    unit: 'min',
    target,
    points: 150,
    personal: true,
  };
};

export const challengesFor = (days, today) =>
  [personalChallenge(days, periodRange('week', today)[0]), ...CHALLENGES].map((challenge) => {
    const [startDay, endDay] = periodRange(challenge.period, today);
    return { personal: false, ...challenge, startDay, endDay };
  });

const METRICS = { ...Object.fromEntries(CHALLENGES.map(({ id, metric }) => [id, metric])), 'personal-stretch': 'minutes' };
const NAMES = { ...Object.fromEntries(CHALLENGES.map(({ id, name }) => [id, name])), 'personal-stretch': 'Your stretch week' };

export const challengeName = (id) => NAMES[id] ?? id;
export const challengeProgress = (participation, days) =>
  sumDays(days, participation.startDay, participation.endDay)[METRICS[participation.challenge]] ?? 0;
