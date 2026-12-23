const DAY_MS = 86400000;
const toDate = (day) => new Date(`${day}T00:00:00Z`);
const toDay = (date) => date.toISOString().slice(0, 10);

export const isDay = (value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = toDate(value);
  return !Number.isNaN(date.getTime()) && toDay(date) === value;
};

export const isTimezone = (value) => {
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: value });
    return true;
  } catch {
    return false;
  }
};

export const todayIn = (timezone, now = new Date()) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);

export const addDays = (day, count) => toDay(new Date(toDate(day).getTime() + count * DAY_MS));
export const diffDays = (from, to) => Math.round((toDate(to) - toDate(from)) / DAY_MS);
export const weekStart = (day) => addDays(day, -((toDate(day).getUTCDay() + 6) % 7));
export const monthStart = (day) => `${day.slice(0, 7)}-01`;
export const monthEnd = (day) => {
  const [year, month] = day.split('-').map(Number);
  return toDay(new Date(Date.UTC(year, month, 0)));
};
export const eachDay = (from, to) =>
  Array.from({ length: diffDays(from, to) + 1 }, (_, index) => addDays(from, index));
