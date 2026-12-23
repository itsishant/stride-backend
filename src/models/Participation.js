import { Schema, model } from 'mongoose';

const participation = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    challenge: { type: String, required: true },
    startDay: { type: String, required: true },
    endDay: { type: String, required: true },
    target: { type: Number, required: true },
    points: { type: Number, required: true },
    progress: { type: Number, default: 0 },
    completedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

participation.index({ user: 1, challenge: 1, startDay: 1 }, { unique: true });
participation.index({ challenge: 1, startDay: 1, progress: -1 });

export const Participation = model('Participation', participation);
