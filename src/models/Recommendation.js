import { Schema, model } from 'mongoose';
import { INTENSITIES, TYPE_IDS } from '../domain/catalog.js';

export const RECOMMENDATION_STATUSES = ['offered', 'accepted', 'dismissed', 'completed'];

const recommendation = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    day: { type: String, required: true },
    type: { type: String, enum: TYPE_IDS, required: true },
    intensity: { type: String, enum: INTENSITIES, required: true },
    minutes: { type: Number, required: true },
    points: { type: Number, required: true },
    match: { type: Number, required: true },
    reason: { type: String, required: true },
    features: { type: Map, of: Number, required: true },
    status: { type: String, enum: RECOMMENDATION_STATUSES, default: 'offered' },
    statusBefore: { type: String, enum: RECOMMENDATION_STATUSES },
  },
  { timestamps: true },
);

recommendation.index({ user: 1, day: -1, type: 1 }, { unique: true });
recommendation.index({ day: 1 });

export const Recommendation = model('Recommendation', recommendation);
