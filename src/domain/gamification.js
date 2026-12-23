import { addDays, diffDays } from '../lib/dates.js';
import { sumDays } from './totals.js';

const LEVEL_TITLES = ['Warm-up', 'First lap', 'Pacer', 'Strider', 'Front runner', 'Distance', 'Tempo', 'Relay captain', 'Record chaser', 'Champion'];
const levelFloor = (level) => 60 * level * (level - 1);

export const levelFor = (points) => {
  const level = Math.floor((1 + Math.sqrt(1 + points / 15)) / 2);
  return {
    level,
    title: LEVEL_TITLES[Math.min(level, LEVEL_TITLES.length) - 1],
    floor: levelFloor(level),
    next: levelFloor(level + 1),
  };
};

export const BADGES = [
  { id: 'first-step', name: 'First step', hint: 'Log your first activity', goal: 1, points: 20, value: (s) => s.sessions },
  { id: 'streak-3', name: 'Three in a row', hint: 'Move 3 days running', goal: 3, points: 30, value: (s) => s.longestStreak },
  { id: 'streak-7', name: 'Full week', hint: 'Move 7 days running', goal: 7, points: 70, value: (s) => s.longestStreak },
  { id: 'streak-30', name: 'Unbroken month', hint: 'Move 30 days running', goal: 30, points: 300, value: (s) => s.longestStreak },
  { id: 'sessions-10', name: 'Ten down', hint: 'Log 10 activities', goal: 10, points: 40, value: (s) => s.sessions },
  { id: 'sessions-50', name: 'Fifty strong', hint: 'Log 50 activities', goal: 50, points: 150, value: (s) => s.sessions },
  { id: 'long-haul', name: 'Long haul', hint: 'Finish one 60-minute session', goal: 60, points: 40, value: (s) => s.longest },
  { id: 'all-rounder', name: 'All-rounder', hint: 'Try 5 different activities', goal: 5, points: 60, value: (s) => s.types },
  { id: 'marathon', name: 'Marathon total', hint: 'Cover 42 km in total', goal: 42, points: 120, value: (s) => s.distanceKm },
  { id: 'thousand', name: 'Thousand minutes', hint: 'Reach 1,000 active minutes', goal: 1000, points: 150, value: (s) => s.minutes },
  { id: 'challenger', name: 'Challenger', hint: 'Finish a challenge', goal: 1, points: 50, value: (s) => s.challengesCompleted },
  { id: 'closer', name: 'Closer', hint: 'Finish 5 challenges', goal: 5, points: 200, value: (s) => s.challengesCompleted },
];

export const streaksOf = (days) => {
  let run = 0;
  let longest = 0;
  days.forEach(({ day }, index) => {
    run = index > 0 && diffDays(days[index - 1].day, day) === 1 ? run + 1 : 1;
    longest = Math.max(longest, run);
  });
  return { streak: run, longestStreak: longest, lastActiveDay: days.at(-1)?.day ?? null };
};

export const liveStreak = (stats, today) =>
  stats.lastActiveDay && stats.lastActiveDay >= addDays(today, -1) ? stats.streak : 0;

export const buildStats = (days, completed, heldBadges, now = new Date()) => {
  const totals = sumDays(days);
  const facts = { ...totals, ...streaksOf(days), challengesCompleted: completed.length };
  const heldAt = new Map(heldBadges.map((badge) => [badge.id, badge.earnedAt]));
  const earned = BADGES.filter((badge) => badge.value(facts) >= badge.goal);
  const bonus = [...completed, ...earned].reduce((sum, item) => sum + item.points, 0);
  return {
    points: totals.points + bonus,
    streak: facts.streak,
    longestStreak: facts.longestStreak,
    lastActiveDay: facts.lastActiveDay,
    sessions: totals.sessions,
    minutes: totals.minutes,
    distanceKm: totals.distanceKm,
    calories: totals.calories,
    challengesCompleted: completed.length,
    badges: earned.map(({ id }) => ({ id, earnedAt: heldAt.get(id) ?? now })),
  };
};

export const badgeWall = (stats, totals) => {
  const facts = { ...totals, longestStreak: stats.longestStreak, challengesCompleted: stats.challengesCompleted };
  const heldAt = new Map(stats.badges.map((badge) => [badge.id, badge.earnedAt]));
  return BADGES.map(({ value, ...badge }) => ({
    ...badge,
    progress: Math.min(badge.goal, value(facts)),
    earnedAt: heldAt.get(badge.id) ?? null,
  }));
};
