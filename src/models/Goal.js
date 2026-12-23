import { Schema, model } from 'mongoose';

export const GOAL_METRICS = ['minutes', 'sessions', 'distanceKm', 'calories', 'steps'];
export const GOAL_PERIODS = ['day', 'week'];

const goal = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    metric: { type: String, enum: GOAL_METRICS, required: true },
    period: { type: String, enum: GOAL_PERIODS, required: true },
    target: { type: Number, required: true },
  },
  { timestamps: true },
);

goal.index({ user: 1, metric: 1, period: 1 }, { unique: true });

export const Goal = model('Goal', goal);
