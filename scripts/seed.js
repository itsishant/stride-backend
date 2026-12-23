import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { config, isProduction } from '../src/config.js';
import { ACTIVITY_TYPES, caloriesFor, pointsFor } from '../src/domain/catalog.js';
import { challengesFor } from '../src/domain/challenges.js';
import { refreshProgress } from '../src/domain/progress.js';
import { todaysRecommendations } from '../src/domain/recommender.js';
import { dayTotals } from '../src/domain/totals.js';
import { addDays, todayIn } from '../src/lib/dates.js';
import { Activity } from '../src/models/Activity.js';
import { Goal } from '../src/models/Goal.js';
import { Participation } from '../src/models/Participation.js';
import { Recommendation } from '../src/models/Recommendation.js';
import { User } from '../src/models/User.js';

if (isProduction) {
  console.error('Demo accounts share a public password, so they are not created in production.');
  process.exit(1);
}

const PASSWORD = 'stride-demo-2026';
const HISTORY_DAYS = 60;
const PEOPLE = [
  { name: 'Ananya Sharma', avatar: 'f1', focus: 'stamina', experience: 'intermediate', weightKg: 58, likes: ['running', 'yoga', 'badminton'], habit: 0.8 },
  { name: 'Kabir Mehta', avatar: 'm1', focus: 'strength', experience: 'advanced', weightKg: 76, likes: ['strength', 'running', 'football'], habit: 0.75 },
  { name: 'Meera Iyer', avatar: 'f2', focus: 'flexibility', experience: 'beginner', weightKg: 54, likes: ['yoga', 'dance', 'walking'], habit: 0.6 },
  { name: 'Rohan Das', avatar: 'm2', focus: 'weight', experience: 'beginner', weightKg: 84, likes: ['walking', 'cycling'], habit: 0.45 },
  { name: 'Zoya Khan', avatar: 'f3', focus: 'stamina', experience: 'intermediate', weightKg: 61, likes: ['cycling', 'swimming'], habit: 0.65 },
  { name: 'Arjun Nair', avatar: 'm3', focus: 'stamina', experience: 'intermediate', weightKg: 70, likes: ['football', 'running', 'hiit'], habit: 0.55 },
  { name: 'Tara Bose', avatar: 'f4', focus: 'weight', experience: 'beginner', weightKg: 66, likes: ['dance', 'skipping', 'walking'], habit: 0.5 },
  { name: 'Dev Malhotra', avatar: 'm4', focus: 'strength', experience: 'intermediate', weightKg: 73, likes: ['strength', 'badminton'], habit: 0.4 },
];
const PACE = { walking: 5, running: 9, cycling: 18, swimming: 2.5 };

const randomFrom = (seed) => {
  let state = seed;
  return () => {
    state = (state * 48271) % 2147483647;
    return state / 2147483647;
  };
};

const seedPerson = async ({ habit, ...person }, index, passwordHash) => {
  const random = randomFrom(index + 11);
  const email = `${person.name.split(' ')[0].toLowerCase()}@stride.demo`;
  const old = await User.findOne({ email });
  if (old) {
    await Promise.all([Activity, Goal, Participation, Recommendation].map((Model) => Model.deleteMany({ user: old._id })));
    await User.deleteOne({ _id: old._id });
  }
  const createdAt = new Date(Date.now() - HISTORY_DAYS * 86400000);
  const user = await User.create({ ...person, email, passwordHash, onboarded: true, createdAt });
  const today = todayIn(user.timezone);
  const activities = [];
  const recommendations = [];

  for (let back = HISTORY_DAYS; back >= 0; back -= 1) {
    const day = addDays(today, -back);
    const type = person.likes[Math.floor(random() * person.likes.length)];
    const intensity = ['easy', 'moderate', 'moderate', 'hard'][Math.floor(random() * 4)];
    const minutes = 20 + Math.floor(random() * 9) * 5;
    const moved = index === 0 && back > 0 && back < 6 ? true : back > 0 && random() < habit;
    if (moved) {
      const distanceKm = PACE[type] ? Math.round(((PACE[type] * minutes) / 60) * 10) / 10 : 0;
      activities.push({
        user: user._id,
        type,
        intensity,
        minutes,
        distanceKm,
        steps: ACTIVITY_TYPES[type].steps ? Math.round(distanceKm * 1300) : 0,
        day,
        calories: caloriesFor(type, intensity, minutes, user.weightKg),
        points: pointsFor(intensity, minutes),
      });
    }
    if (back > 0 && random() < 0.7) {
      const status = moved ? 'completed' : random() < 0.5 ? 'dismissed' : 'offered';
      recommendations.push({
        user: user._id,
        day,
        type,
        intensity,
        minutes,
        points: pointsFor(intensity, minutes),
        match: 60 + Math.floor(random() * 35),
        reason: `${ACTIVITY_TYPES[type].label} is one of your favourites.`,
        features: { bias: 1, like: 1 },
        status,
      });
    }
  }

  await Activity.insertMany(activities);
  await Recommendation.insertMany(recommendations);
  await Goal.insertMany([
    { user: user._id, metric: 'minutes', period: 'week', target: 180 },
    { user: user._id, metric: 'sessions', period: 'week', target: 5 },
    { user: user._id, metric: 'distanceKm', period: 'week', target: 15 },
  ]);
  const challenges = challengesFor(await dayTotals(user._id), today).filter((_, position) => (position + index) % 3 !== 0);
  await Participation.insertMany(
    challenges.map(({ id, startDay, endDay, target, points }) => ({ user: user._id, challenge: id, startDay, endDay, target, points })),
  );
  await refreshProgress(user._id);
  await todaysRecommendations(await User.findById(user._id), today);
  return email;
};

await mongoose.connect(config.MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
const passwordHash = await bcrypt.hash(PASSWORD, 11);
for (const [index, person] of PEOPLE.entries()) console.log(`Created ${await seedPerson(person, index, passwordHash)}`);
console.log(`Password for every demo account: ${PASSWORD}`);
await mongoose.disconnect();
