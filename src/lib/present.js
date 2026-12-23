import { levelFor, liveStreak } from '../domain/gamification.js';
import { todayIn } from './dates.js';

export const presentUser = (user) => ({
  id: user.id,
  name: user.name,
  email: user.email,
  avatar: user.avatar,
  timezone: user.timezone,
  onboarded: user.onboarded,
  experience: user.experience,
  focus: user.focus,
  weightKg: user.weightKg,
  likes: user.likes,
  points: user.stats.points,
  streak: liveStreak(user.stats, todayIn(user.timezone)),
  level: levelFor(user.stats.points),
  createdAt: user.createdAt,
});

export const publicName = (name) => {
  const [first, ...rest] = name.trim().split(/\s+/);
  return rest.length ? `${first} ${Array.from(rest.at(-1))[0].toUpperCase()}.` : first;
};
