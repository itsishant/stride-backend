import { Participation } from '../models/Participation.js';
import { User } from '../models/User.js';
import { challengeName, challengeProgress } from './challenges.js';
import { BADGES, buildStats, levelFor } from './gamification.js';
import { dayTotals } from './totals.js';

const nothingNew = { points: 0, level: null, badges: [], challenges: [] };

export const refreshProgress = async (userId) => {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const user = await User.findByIdAndUpdate(userId, { $inc: { statsRev: 1 } }, { returnDocument: 'after' });
    const [days, joined] = await Promise.all([dayTotals(user._id), Participation.find({ user: user._id }).lean()]);
    const now = new Date();
    const evaluated = joined.map((entry) => {
      const progress = challengeProgress(entry, days);
      return { ...entry, progress, completedAt: progress >= entry.target ? (entry.completedAt ?? now) : null };
    });
    const before = user.stats.toObject();
    const stats = buildStats(days, evaluated.filter((entry) => entry.completedAt), before.badges, now);
    const saved = await User.findOneAndUpdate(
      { _id: user._id, statsRev: user.statsRev },
      { $set: { stats } },
      { returnDocument: 'after' },
    );
    if (!saved) continue;

    const changed = evaluated.filter(
      (entry, index) => entry.progress !== joined[index].progress || entry.completedAt !== joined[index].completedAt,
    );
    if (changed.length) {
      await Participation.bulkWrite(
        changed.map(({ _id, progress, completedAt }) => ({
          updateOne: { filter: { _id }, update: { $set: { progress, completedAt } } },
        })),
      );
    }

    const held = new Set(before.badges.map((badge) => badge.id));
    const earned = new Set(stats.badges.map((badge) => badge.id).filter((id) => !held.has(id)));
    const level = levelFor(stats.points);
    return {
      points: stats.points - before.points,
      level: level.level > levelFor(before.points).level ? level : null,
      badges: BADGES.filter((badge) => earned.has(badge.id)).map(({ id, name }) => ({ id, name })),
      challenges: evaluated
        .filter((entry, index) => entry.completedAt && !joined[index].completedAt)
        .map((entry) => ({ id: entry.challenge, name: challengeName(entry.challenge), points: entry.points })),
    };
  }
  return nothingNew;
};
