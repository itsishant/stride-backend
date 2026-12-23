import { Schema, model } from 'mongoose';
import { INTENSITIES, TYPE_IDS } from '../domain/catalog.js';

const activity = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    type: { type: String, enum: TYPE_IDS, required: true },
    intensity: { type: String, enum: INTENSITIES, required: true },
    minutes: { type: Number, required: true },
    distanceKm: { type: Number, default: 0 },
    steps: { type: Number, default: 0 },
    reps: { type: Number, default: 0 },
    calories: { type: Number, required: true },
    points: { type: Number, required: true },
    day: { type: String, required: true },
    note: { type: String, default: '' },
  },
  { timestamps: true },
);

activity.index({ user: 1, day: -1, _id: -1 });
activity.index({ day: 1 });

export const Activity = model('Activity', activity);
