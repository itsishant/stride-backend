import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { daysAgo, session, startApi } from './helper.js';

const { member } = startApi();

describe('activities', () => {
  it('logs an activity with calories, points and rewards', async () => {
    const api = await member();
    const { status, body } = await api.post('/activities', session({ distanceKm: 2.5, steps: 3200, note: ' Evening loop ' }));
    assert.equal(status, 201);
    assert.equal(body.activity.points, 45);
    assert.equal(body.activity.calories, 124);
    assert.equal(body.activity.note, 'Evening loop');
    assert.deepEqual(body.rewards.badges.map(({ id }) => id), ['first-step']);
    assert.equal(body.rewards.points, 65);
  });

  it('rejects impossible input', async () => {
    const api = await member();
    const bad = [
      { type: 'chess' }, { intensity: 'extreme' }, { minutes: 0 }, { minutes: -5 }, { minutes: 601 }, { minutes: 10.5 }, { minutes: '30' },
      { day: daysAgo(-1) }, { day: daysAgo(31) }, { day: '2026-02-30' }, { day: 'today' }, { distanceKm: -1 }, { distanceKm: 40 },
      { steps: 100001 }, { note: 'x'.repeat(201) }, { minutes: null },
    ];
    for (const change of bad) assert.equal((await api.post('/activities', session(change))).status, 400, JSON.stringify(change));
    assert.equal((await api.get('/activities')).body.total, 0);
  });

  it('drops distance and steps where they make no sense', async () => {
    const api = await member();
    const { body } = await api.post('/activities', session({ type: 'yoga', distanceKm: 4, steps: 900 }));
    assert.equal(body.activity.distanceKm, 0);
    assert.equal(body.activity.steps, 0);
  });

  it('refuses more than 24 hours in one day', async () => {
    const api = await member();
    await api.post('/activities', session({ minutes: 600 }));
    await api.post('/activities', session({ minutes: 600 }));
    assert.equal((await api.post('/activities', session({ minutes: 241 }))).status, 400);
    assert.equal((await api.post('/activities', session({ minutes: 240 }))).status, 201);
  });

  it('holds the 24-hour limit when requests race and when an edit breaks it', async () => {
    const api = await member();
    await Promise.all(Array.from({ length: 6 }, () => api.post('/activities', session({ minutes: 600 }))));
    assert.equal((await api.get('/progress')).body.totals.today.minutes, 1200);
    const last = await Promise.all([200, 200].map((minutes) => api.post('/activities', session({ minutes }))));
    assert.deepEqual(last.map(({ status }) => status).sort(), [201, 400]);
    assert.equal((await api.get('/progress')).body.totals.today.minutes, 1400);
    const other = await member();
    await other.post('/activities', session({ minutes: 600 }));
    await other.post('/activities', session({ minutes: 600 }));
    const { activity } = (await other.post('/activities', session({ minutes: 100 }))).body;
    assert.equal((await other.put(`/activities/${activity._id}`, session({ minutes: 300 }))).status, 400);
    assert.equal((await other.get('/progress')).body.totals.today.minutes, 1300);
  });

  it('adds a point per counted rep to strength and HIIT sessions only', async () => {
    const api = await member();
    const strength = session({ type: 'strength', minutes: 2, reps: 12 });
    const { activity } = (await api.post('/activities', strength)).body;
    assert.deepEqual([activity.reps, activity.points], [12, 15]);
    const edited = await api.put(`/activities/${activity._id}`, session({ type: 'strength', minutes: 4 }));
    assert.deepEqual([edited.body.activity.reps, edited.body.activity.points], [12, 18]);
    const moved = await api.put(`/activities/${activity._id}`, session({ type: 'yoga', minutes: 4 }));
    assert.deepEqual([moved.body.activity.reps, moved.body.activity.points], [0, 6]);
    const jacks = (await api.post('/activities', session({ type: 'hiit', minutes: 1, reps: 70 }))).body.activity;
    assert.deepEqual([jacks.reps, jacks.points], [70, 72]);
    for (const reps of [-1, 1.5, 1001, '12', 241]) assert.equal((await api.post('/activities', { ...strength, reps })).status, 400, String(reps));
  });

  it('caps daily points at 300', async () => {
    const api = await member();
    await api.post('/activities', session({ type: 'cycling', intensity: 'hard', minutes: 600 }));
    const { body } = await api.get('/progress');
    assert.equal(body.totals.today.points, 300);
    assert.equal(body.user.points, 300 + 20 + 40);
  });

  it('pages and filters the history', async () => {
    const api = await member();
    for (let back = 0; back < 5; back += 1) await api.post('/activities', session({ day: daysAgo(back), type: back % 2 ? 'yoga' : 'walking' }));
    const first = (await api.get('/activities?limit=2')).body;
    assert.deepEqual([first.total, first.pages, first.items.length, first.items[0].day], [5, 3, 2, daysAgo(0)]);
    assert.equal((await api.get('/activities?limit=2&page=3')).body.items.length, 1);
    assert.equal((await api.get('/activities?limit=2&page=9')).body.items.length, 0);
    assert.equal((await api.get('/activities?type=yoga')).body.total, 2);
    for (const query of ['page=0', 'limit=51', 'type=chess', 'page=abc', 'type[$ne]=yoga&type[$gt]=']) {
      assert.notEqual((await api.get(`/activities?${query}`)).status, 500, query);
    }
    assert.equal((await api.get('/activities?page=0')).status, 400);
  });

  it('recalculates rewards on edit and delete', async () => {
    const api = await member();
    const { body } = await api.post('/activities', session({ minutes: 60 }));
    assert.equal((await api.get('/me')).body.user.points, 90 + 20 + 40);
    assert.equal((await api.put(`/activities/${body.activity._id}`, session({ minutes: 20 }))).body.activity.points, 30);
    assert.equal((await api.get('/me')).body.user.points, 30 + 20);
    assert.equal((await api.delete(`/activities/${body.activity._id}`)).status, 204);
    const { body: progress } = await api.get('/progress');
    assert.equal(progress.user.points, 0);
    assert.equal(progress.badges.filter((badge) => badge.earnedAt).length, 0);
  });

  it('keeps members out of each other’s activities', async () => {
    const [owner, stranger] = [await member(), await member()];
    const { activity } = (await owner.post('/activities', session())).body;
    assert.equal((await stranger.put(`/activities/${activity._id}`, session())).status, 404);
    assert.equal((await stranger.delete(`/activities/${activity._id}`)).status, 404);
    assert.equal((await stranger.get('/activities')).body.total, 0);
    assert.equal((await owner.delete('/activities/not-an-id')).status, 404);
  });

  it('stays correct when many activities arrive at once', async () => {
    const api = await member();
    const results = await Promise.all(Array.from({ length: 8 }, (_, back) => api.post('/activities', session({ day: daysAgo(back) }))));
    assert.ok(results.every(({ status }) => status === 201));
    const { body } = await api.get('/progress');
    assert.equal(body.streak, 8);
    assert.equal(body.user.points, 8 * 45 + 20 + 30 + 70);
  });
});

describe('streaks', () => {
  it('survives a day that is not over yet and breaks after a full missed day', async () => {
    const alive = await member();
    for (const back of [1, 2, 3]) await alive.post('/activities', session({ day: daysAgo(back) }));
    const { body } = await alive.get('/progress');
    assert.deepEqual([body.streak, body.activeToday, body.longestStreak], [3, false, 3]);

    const broken = await member();
    for (const back of [2, 3, 4, 5]) await broken.post('/activities', session({ day: daysAgo(back) }));
    const after = (await broken.get('/progress')).body;
    assert.deepEqual([after.streak, after.longestStreak], [0, 4]);
  });
});

describe('goals', () => {
  it('creates, measures, edits and deletes goals', async () => {
    const api = await member();
    const { status, body } = await api.post('/goals', { metric: 'minutes', period: 'day', target: 45 });
    assert.equal(status, 201);
    await api.post('/activities', session());
    let [goal] = (await api.get('/goals')).body.items;
    assert.deepEqual([goal.value, goal.done], [30, false]);
    assert.equal((await api.patch(`/goals/${body.goal._id}`, { target: 30 })).body.goal.done, true);
    assert.equal((await api.post('/goals', { metric: 'minutes', period: 'day', target: 10 })).status, 409);
    for (const bad of [{ metric: 'luck', period: 'day', target: 5 }, { metric: 'steps', period: 'year', target: 5 }, { metric: 'steps', period: 'day', target: 0 }, { metric: 'steps', period: 'day' }]) {
      assert.equal((await api.post('/goals', bad)).status, 400);
    }
    assert.equal((await api.patch(`/goals/${body.goal._id}`, { target: 0 })).status, 400);
    const stranger = await member();
    assert.equal((await stranger.patch(`/goals/${body.goal._id}`, { target: 5 })).status, 404);
    assert.equal((await stranger.delete(`/goals/${body.goal._id}`)).status, 404);
    assert.equal((await api.delete(`/goals/${body.goal._id}`)).status, 204);
    assert.equal((await api.delete(`/goals/${body.goal._id}`)).status, 404);
  });
});
