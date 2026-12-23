import { addDays, diffDays } from '../lib/dates.js';
import { Activity } from '../models/Activity.js';
import { Recommendation } from '../models/Recommendation.js';
import { User } from '../models/User.js';
import { ACTIVITY_TYPES, INTENSITIES, TYPE_IDS, pointsFor } from './catalog.js';
import { dayTotals, sumDays } from './totals.js';

const DAILY_PICKS = 3;
const LEARNING_RATE = 0.3;
const PRIOR_WEIGHTS = { bias: -2.4, like: 1.4, focus: 1.1, habit: 0.6, fresh: 0.4, recovery: 1.8, ease: 0.9, taste: 1.2, explore: 0.3 };
const DEFAULT_MINUTES = { beginner: 20, intermediate: 30, advanced: 40 };
const STATE_FACTOR = { new: 1, restart: 0.7, recover: 0.6, steady: 1.05, build: 1.15 };
const MINUTE_CAP = { hiit: 30, skipping: 25, stretching: 25 };

const sigmoid = (value) => 1 / (1 + Math.exp(-value));

export const analyse = (days, today, experience) => {
  const past = days.filter(({ day }) => day < today && day >= addDays(today, -28));
  const month = sumDays(past);
  if (!past.length) return { state: 'new', usual: DEFAULT_MINUTES[experience], gap: 0, activeDays: 0, weeklyMinutes: 0 };

  const load = (from) => past.reduce((sum, day) => (day.day >= from ? sum + day.minutes + day.hardMinutes : sum), 0);
  const span = diffDays(past[0].day, today);
  const acute = load(addDays(today, -7));
  const chronic = (load('') / Math.max(span, 7)) * 7;
  const last = past.at(-1);
  const gap = diffDays(last.day, today);

  let state = 'steady';
  if (gap >= 4) state = 'restart';
  else if ((gap === 1 && last.hardMinutes >= 30) || (span >= 14 && acute > 90 && acute / chronic > 1.5)) state = 'recover';
  else if (span >= 14 && acute / chronic < 0.8) state = 'build';

  return {
    state,
    usual: Math.round(month.minutes / month.sessions),
    gap,
    activeDays: month.activeDays,
    weeklyMinutes: Math.round((month.minutes / Math.max(span, 7)) * 7),
  };
};

const prescribe = (type, analysis, experience) => {
  const { state, usual, activeDays } = analysis;
  let level = experience === 'beginner' && activeDays < 8 ? 0 : 1;
  if (experience === 'advanced' && (state === 'steady' || state === 'build')) level = 2;
  if (state === 'recover' || state === 'restart') level = 0;
  if (ACTIVITY_TYPES[type].group === 'mobility') level = Math.min(level, 1);
  const wanted = Math.round((usual * STATE_FACTOR[state]) / 5) * 5;
  const minutes = Math.min(MINUTE_CAP[type] ?? 90, Math.max(10, wanted));
  return { intensity: INTENSITIES[level], minutes };
};

const recoveryFit = (type, state) => {
  if (state !== 'recover' && state !== 'restart') return 0;
  if (ACTIVITY_TYPES[type].group === 'mobility') return state === 'recover' ? 1 : 0.6;
  if (type === 'walking') return 0.8;
  return -0.6;
};

const featuresFor = (type, { user, analysis, days, responses, today }) => {
  const recent = days.filter(({ day }) => day >= addDays(today, -28) && day < today);
  const withType = recent.filter(({ types }) => types.includes(type));
  const { yes = 0, seen = 0 } = responses.get(type) ?? {};
  return {
    bias: 1,
    like: user.likes.includes(type) ? 1 : 0,
    focus: ACTIVITY_TYPES[type].focus.includes(user.focus) ? 1 : 0,
    habit: recent.length ? withType.length / recent.length : 0,
    fresh: withType.length ? Math.min(1, diffDays(withType.at(-1).day, today) / 7) : 1,
    recovery: recoveryFit(type, analysis.state),
    ease: user.experience === 'beginner' ? ACTIVITY_TYPES[type].entry : 0.8,
    taste: ((yes + 1) / (seen + 2)) * 2 - 1,
    explore: 1 / Math.sqrt(1 + seen),
  };
};

const predict = (features, learned) =>
  sigmoid(Object.entries(features).reduce((sum, [key, value]) => sum + (PRIOR_WEIGHTS[key] + (learned.get(key) ?? 0)) * value, 0));

const FOCUS_TEXT = { stamina: 'stamina', strength: 'strength', flexibility: 'flexibility', weight: 'weight' };

const explain = (type, features, minutes, analysis, user) => {
  const { label } = ACTIVITY_TYPES[type];
  const candidates = {
    like: `${label} is one of your favourites.`,
    focus: `${label} supports your ${FOCUS_TEXT[user.focus]} goal.`,
    habit: `${label} is already part of your routine.`,
    recovery: analysis.state === 'recover' ? 'Your recent load was high, so this one is gentle.' : `An easy way back after ${analysis.gap} days off.`,
    taste: `You usually say yes to ${label.toLowerCase()}.`,
    fresh: `You haven't done ${label.toLowerCase()} lately.`,
  };
  const top = Object.keys(candidates).sort(
    (a, b) => features[b] * PRIOR_WEIGHTS[b] - features[a] * PRIOR_WEIGHTS[a],
  )[0];
  if (analysis.state === 'new') return `${candidates[top]} A short session to get started.`;
  if (minutes > analysis.usual) return `${candidates[top]} Slightly longer than your usual ${analysis.usual} minutes.`;
  if (minutes < analysis.usual) return `${candidates[top]} Shorter than your usual ${analysis.usual} minutes.`;
  return `${candidates[top]} Matches your usual ${analysis.usual} minutes.`;
};

export const rank = (context) =>
  TYPE_IDS.filter((type) => !context.excluded.has(type))
    .map((type) => {
      const features = featuresFor(type, context);
      const plan = prescribe(type, context.analysis, context.user.experience);
      return {
        type,
        ...plan,
        points: pointsFor(plan.intensity, plan.minutes),
        match: Math.round(predict(features, context.user.learned) * 100),
        score: predict(features, context.user.learned),
        reason: explain(type, features, plan.minutes, context.analysis, context.user),
        features,
      };
    })
    .sort((a, b) => b.score - a.score || a.type.localeCompare(b.type));

const pickVaried = (ranked, count, usedGroups) => {
  const picks = [];
  for (const varied of [true, false]) {
    for (const option of ranked) {
      if (picks.length === count) return picks;
      const { group } = ACTIVITY_TYPES[option.type];
      if (picks.includes(option) || (varied && usedGroups.has(group))) continue;
      usedGroups.add(group);
      picks.push(option);
    }
  }
  return picks;
};

const responsesOf = async (user) => {
  const rows = await Recommendation.aggregate([
    { $match: { user, status: { $ne: 'offered' } } },
    { $group: { _id: '$type', seen: { $sum: 1 }, yes: { $sum: { $cond: [{ $eq: ['$status', 'dismissed'] }, 0, 1] } } } },
  ]);
  return new Map(rows.map(({ _id, ...counts }) => [_id, counts]));
};

export const todaysRecommendations = async (user, today) => {
  const filter = { user: user._id, day: today };
  const [existing, days] = await Promise.all([
    Recommendation.find(filter).lean(),
    dayTotals(user._id, addDays(today, -28)),
  ]);
  const analysis = analyse(days, today, user.experience);
  const open = existing.filter(({ status }) => status !== 'dismissed');
  const missing = DAILY_PICKS - open.length;
  if (missing > 0) {
    const doneToday = days.find(({ day }) => day === today)?.types ?? [];
    const excluded = new Set([...existing.map(({ type }) => type), ...doneToday]);
    const responses = await responsesOf(user._id);
    const ranked = rank({ user, analysis, days, responses, today, excluded });
    const picks = pickVaried(ranked, missing, new Set(open.map(({ type }) => ACTIVITY_TYPES[type].group)));
    if (picks.length) {
      await Recommendation.bulkWrite(
        picks.map(({ score, type, ...pick }) => ({
          updateOne: {
            filter: { ...filter, type },
            update: { $setOnInsert: { ...pick, status: 'offered' } },
            upsert: true,
          },
        })),
        { ordered: false },
      ).catch((error) => {
        if (error.code !== 11000) throw error;
      });
    }
  }
  const items = await Recommendation.find({ ...filter, status: { $ne: 'dismissed' } })
    .sort({ _id: 1 })
    .select('type intensity minutes points match reason status')
    .lean();
  return { analysis, items: items.slice(0, Math.max(DAILY_PICKS, open.length)) };
};

const learn = async (recommendation, liked) => {
  const user = await User.findById(recommendation.user).select('learned');
  const features = Object.fromEntries(recommendation.features);
  const error = (liked ? 1 : 0) - predict(features, user.learned);
  const steps = Object.entries(features)
    .filter(([, value]) => value !== 0)
    .map(([key, value]) => [`learned.${key}`, LEARNING_RATE * error * value]);
  await User.updateOne({ _id: user._id }, { $inc: Object.fromEntries(steps) });
};

export const respond = async (userId, id, status) => {
  const recommendation = await Recommendation.findOneAndUpdate(
    { _id: id, user: userId, status: 'offered' },
    { $set: { status } },
    { returnDocument: 'after' },
  );
  if (recommendation) await learn(recommendation, status === 'accepted');
  return recommendation;
};

export const syncCompletion = async (user, day, type) => {
  const logged = await Activity.exists({ user, day, type });
  if (!logged) {
    await Recommendation.updateOne(
      { user, day, type, status: 'completed' },
      [{ $set: { status: { $ifNull: ['$statusBefore', 'accepted'] } } }],
      { updatePipeline: true },
    );
    return false;
  }
  const previous = await Recommendation.findOneAndUpdate(
    { user, day, type, status: { $in: ['offered', 'accepted'] } },
    [{ $set: { statusBefore: '$status', status: 'completed' } }],
    { updatePipeline: true },
  );
  if (previous?.status === 'offered') await learn(previous, true);
  return Boolean(previous);
};
