import { Schema, model } from 'mongoose';
import { AVATARS, EXPERIENCE, FOCUSES, TYPE_IDS } from '../domain/catalog.js';

const badge = new Schema({ id: String, earnedAt: Date }, { _id: false });

const user = new Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true, select: false },
    tokenVersion: { type: Number, default: 0 },
    avatar: { type: String, enum: AVATARS, default: 'f1' },
    timezone: { type: String, default: 'Asia/Kolkata' },
    onboarded: { type: Boolean, default: false },
    experience: { type: String, enum: EXPERIENCE, default: 'beginner' },
    focus: { type: String, enum: FOCUSES, default: 'stamina' },
    weightKg: { type: Number, default: 65 },
    likes: { type: [{ type: String, enum: TYPE_IDS }], default: [] },
    learned: { type: Map, of: Number, default: {} },
    statsRev: { type: Number, default: 0 },
    stats: {
      points: { type: Number, default: 0 },
      streak: { type: Number, default: 0 },
      longestStreak: { type: Number, default: 0 },
      lastActiveDay: { type: String, default: null },
      sessions: { type: Number, default: 0 },
      minutes: { type: Number, default: 0 },
      distanceKm: { type: Number, default: 0 },
      calories: { type: Number, default: 0 },
      challengesCompleted: { type: Number, default: 0 },
      badges: { type: [badge], default: [] },
    },
  },
  { timestamps: true },
);

export const User = model('User', user);
