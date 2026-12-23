export const INTENSITIES = ['easy', 'moderate', 'hard'];
export const POINTS_PER_MINUTE = { easy: 1, moderate: 1.5, hard: 2 };
export const POINTS_PER_REP = 1;
export const DAILY_POINT_CAP = 300;

export const ACTIVITY_TYPES = {
  walking: { label: 'Walking', met: [2.8, 3.8, 5], group: 'cardio', focus: ['stamina', 'weight'], topSpeed: 10, steps: true, entry: 1 },
  running: { label: 'Running', met: [7, 9.8, 11.8], group: 'cardio', focus: ['stamina', 'weight'], topSpeed: 25, steps: true, entry: 0.5 },
  cycling: { label: 'Cycling', met: [4, 6.8, 10], group: 'cardio', focus: ['stamina', 'weight'], topSpeed: 60, steps: false, entry: 0.8 },
  swimming: { label: 'Swimming', met: [4.8, 5.8, 9.8], group: 'cardio', focus: ['stamina', 'strength'], topSpeed: 8, steps: false, entry: 0.5 },
  yoga: { label: 'Yoga', met: [2.3, 3, 4], group: 'mobility', focus: ['flexibility'], topSpeed: 0, steps: false, entry: 1 },
  stretching: { label: 'Stretching', met: [2.3, 2.5, 2.8], group: 'mobility', focus: ['flexibility'], topSpeed: 0, steps: false, entry: 1 },
  strength: { label: 'Strength', met: [3.5, 5, 6], group: 'strength', focus: ['strength', 'weight'], topSpeed: 0, steps: false, reps: true, entry: 0.7 },
  hiit: { label: 'HIIT', met: [5, 7.5, 9.5], group: 'strength', focus: ['strength', 'weight', 'stamina'], topSpeed: 0, steps: false, reps: true, entry: 0.3 },
  skipping: { label: 'Skipping', met: [8.3, 11.3, 12.3], group: 'cardio', focus: ['stamina', 'weight'], topSpeed: 0, steps: false, entry: 0.6 },
  dance: { label: 'Dance', met: [3, 5, 7.8], group: 'play', focus: ['flexibility', 'weight'], topSpeed: 0, steps: false, entry: 0.9 },
  badminton: { label: 'Badminton', met: [4.5, 5.5, 7], group: 'play', focus: ['stamina', 'flexibility'], topSpeed: 0, steps: false, entry: 0.8 },
  football: { label: 'Football', met: [5, 7, 10], group: 'play', focus: ['stamina', 'strength'], topSpeed: 0, steps: false, entry: 0.6 },
};

export const TYPE_IDS = Object.keys(ACTIVITY_TYPES);
export const FOCUSES = ['stamina', 'strength', 'flexibility', 'weight'];
export const EXPERIENCE = ['beginner', 'intermediate', 'advanced'];
export const AVATARS = ['m1', 'm2', 'm3', 'm4', 'f1', 'f2', 'f3', 'f4'];

export const caloriesFor = (type, intensity, minutes, weightKg) =>
  Math.round(ACTIVITY_TYPES[type].met[INTENSITIES.indexOf(intensity)] * weightKg * (minutes / 60));

export const pointsFor = (intensity, minutes, reps = 0) => Math.round(minutes * POINTS_PER_MINUTE[intensity]) + reps * POINTS_PER_REP;
