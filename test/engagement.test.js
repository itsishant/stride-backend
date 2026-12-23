import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { daysAgo, session, startApi } from './helper.js';

const { member } = startApi();
const challenge = async (api, id) => (await api.get('/challenges')).body.items.find((item) => item.id === id);

describe('challenges', () => {
  it('joins, completes, pays once and reverses when the activity goes', async () => {
    const api = await member('Asha Rao');
    assert.equal((await api.post('/challenges/move-150/join')).status, 201);
    assert.equal((await api.post('/challenges/move-150/join')).status, 409);
    const { body } = await api.post('/activities', session({ minutes: 160 }));
    assert.deepEqual(body.rewards.challenges.map(({ id }) => id), ['move-150']);
    const state = await challenge(api, 'move-150');
    assert.deepEqual([state.joined, state.completed, state.progress, state.people], [true, true, 160, 1]);
    assert.equal((await api.delete('/challenges/move-150/join')).status, 409);
    const paid = (await api.get('/me')).body.user.points;
    await api.post('/activities', session({ type: 'yoga', minutes: 10, intensity: 'easy' }));
    assert.equal((await api.get('/me')).body.user.points, paid + 10);
    assert.equal((await api.get('/challenges')).body.history.length, 1);
    await api.delete(`/activities/${body.activity._id}`);
    assert.equal((await challenge(api, 'move-150')).completed, false);
    assert.equal((await api.get('/me')).body.user.points, 10 + 20);
  });

  it('completes on joining when the work is already done', async () => {
    const api = await member();
    for (const type of ['yoga', 'walking', 'dance']) await api.post('/activities', session({ type }));
    const { body } = await api.post('/challenges/mix-it-up/join');
    assert.equal(body.rewards.challenges[0].id, 'mix-it-up');
  });

  it('leaves, and rejects unknown challenges', async () => {
    const api = await member();
    assert.equal((await api.delete('/challenges/twenty-k/join')).status, 404);
    await api.post('/challenges/twenty-k/join');
    assert.equal((await api.delete('/challenges/twenty-k/join')).status, 204);
    assert.equal((await api.post('/challenges/nope/join')).status, 404);
    assert.equal((await api.get('/challenges/nope/standings')).status, 404);
  });

  it('sets a personal target from history and freezes it on joining', async () => {
    const fresh = await member();
    assert.equal((await challenge(fresh, 'personal-stretch')).target, 60);
    const api = await member();
    for (let back = 7; back < 28; back += 1) await api.post('/activities', session({ day: daysAgo(back), minutes: 60 }));
    const { target } = await challenge(api, 'personal-stretch');
    assert.ok(target > 300 && target <= 600, String(target));
    await api.post('/challenges/personal-stretch/join');
    await api.post('/activities', session({ day: daysAgo(28), minutes: 300 }));
    assert.equal((await challenge(api, 'personal-stretch')).target, target);
    assert.equal((await api.get('/challenges/personal-stretch/standings')).status, 404);
  });

  it('ranks standings and shortens other people’s names', async () => {
    const [first, second] = [await member('Kabir Mehta'), await member('Zoya')];
    for (const [api, minutes] of [[first, 40], [second, 20]]) {
      await api.post('/challenges/five-day-week/join');
      await api.post('/activities', session({ minutes }));
    }
    const { items } = (await first.get('/challenges/five-day-week/standings')).body;
    assert.deepEqual(items.map(({ name, you }) => [name, you]), [['Kabir M.', true], ['Zoya', false]]);
  });
});

describe('recommendations', () => {
  it('offers three varied picks and keeps them for the day', async () => {
    const api = await member();
    await api.patch('/me', { likes: ['yoga', 'running'], focus: 'flexibility' });
    const first = (await api.get('/recommendations')).body;
    assert.equal(first.analysis.state, 'new');
    assert.equal(first.items.length, 3);
    assert.equal(first.items[0].type, 'yoga');
    assert.ok(first.items.every(({ match, reason }) => match > 0 && match <= 100 && reason));
    const again = (await api.get('/recommendations')).body;
    assert.deepEqual(again.items, first.items);
  });

  it('does not duplicate picks when requests race', async () => {
    const api = await member();
    const results = await Promise.all(Array.from({ length: 5 }, () => api.get('/recommendations')));
    assert.ok(results.every(({ status, body }) => status === 200 && body.items.length === 3));
    assert.equal((await api.get('/recommendations')).body.items.length, 3);
  });

  it('replaces dismissed picks and runs out gracefully', async () => {
    const api = await member();
    const seen = new Set();
    for (let round = 0; round < 12; round += 1) {
      const { items } = (await api.get('/recommendations')).body;
      const [pick] = items;
      assert.ok(!seen.has(pick.type));
      seen.add(pick.type);
      assert.equal((await api.post(`/recommendations/${pick._id}/dismiss`)).status, 200);
    }
    assert.equal((await api.get('/recommendations')).body.items.length, 0);
  });

  it('answers each pick once and only for its owner', async () => {
    const [api, stranger] = [await member(), await member()];
    const [pick] = (await api.get('/recommendations')).body.items;
    assert.equal((await stranger.post(`/recommendations/${pick._id}/accept`)).status, 404);
    assert.equal((await api.post(`/recommendations/${pick._id}/accept`)).status, 200);
    assert.equal((await api.post(`/recommendations/${pick._id}/dismiss`)).status, 404);
    assert.equal((await api.post('/recommendations/bad-id/accept')).status, 404);
  });

  it('completes a pick when the activity is logged and reopens it on delete', async () => {
    const api = await member();
    const [pick] = (await api.get('/recommendations')).body.items;
    const { body } = await api.post('/activities', session({ type: pick.type, minutes: pick.minutes, intensity: pick.intensity }));
    assert.equal(body.rewards.recommendationDone, true);
    const status = async () => (await api.get('/recommendations')).body.items.find(({ _id }) => _id === pick._id).status;
    assert.equal(await status(), 'completed');
    await api.delete(`/activities/${body.activity._id}`);
    assert.equal(await status(), 'offered');
    await api.post(`/recommendations/${pick._id}/accept`);
    const again = await api.post('/activities', session({ type: pick.type }));
    assert.equal(await status(), 'completed');
    await api.delete(`/activities/${again.body.activity._id}`);
    assert.equal(await status(), 'accepted');
  });

  it('learns from answers', async () => {
    const { User } = await import('../src/models/User.js');
    const api = await member();
    await api.patch('/me', { likes: ['running'] });
    const pick = (await api.get('/recommendations')).body.items.find(({ type }) => type === 'running');
    await api.post(`/recommendations/${pick._id}/dismiss`);
    const { learned } = await User.findById(api.user.id);
    assert.ok(learned.get('like') < 0);
  });

  it('eases off after a hard day and after a break', async () => {
    const tired = await member();
    await tired.post('/activities', session({ type: 'running', intensity: 'hard', minutes: 60, day: daysAgo(1) }));
    const rest = (await tired.get('/recommendations')).body;
    assert.equal(rest.analysis.state, 'recover');
    assert.ok(rest.items.every(({ intensity }) => intensity === 'easy'));
    const away = await member();
    await away.post('/activities', session({ day: daysAgo(6) }));
    assert.equal((await away.get('/recommendations')).body.analysis.state, 'restart');
  });
});

describe('leaderboard and report', () => {
  it('ranks this week by capped points', async () => {
    const api = await member('Top Mover');
    await api.post('/activities', session({ type: 'cycling', intensity: 'hard', minutes: 500 }));
    const { items } = (await api.get('/leaderboard')).body;
    assert.deepEqual([items[0].name, items[0].points, items[0].rank, items[0].you], ['Top M.', 300, 1, true]);
    assert.ok(!JSON.stringify(items).includes('@'));
  });

  it('measures members and the community with the same formula', async () => {
    const { Activity } = await import('../src/models/Activity.js');
    await Activity.deleteMany({});
    const api = await member('Ravi 😀');
    await api.post('/activities', session({ minutes: 60 }));
    for (const days of [7, 30, 90]) {
      const { consistency, engagement, community } = (await api.get(`/report?days=${days}`)).body;
      assert.deepEqual([consistency, engagement.weeklyMinutes, engagement.weeklySessions], [20, 60, 1]);
      assert.deepEqual([community.people, community.consistency, community.weeklyMinutes, community.weeklySessions], [1, 20, 60, 1]);
    }
    assert.equal((await api.get('/leaderboard')).body.items[0].name, 'Ravi 😀.');
  });

  it('keeps the leaderboard to ten places plus the reader when everyone ties', async () => {
    const { Activity } = await import('../src/models/Activity.js');
    await Activity.deleteMany({});
    const members = await Promise.all(Array.from({ length: 13 }, () => member()));
    await Promise.all(members.map((api) => api.post('/activities', session())));
    const { items } = (await members.at(-1).get('/leaderboard')).body;
    assert.ok(items.length === 10 || items.length === 11);
    assert.equal(items.filter(({ you }) => you).length, 1);
    assert.ok(items.every(({ rank }) => rank === 1));
  });

  it('reports every range, including an empty one', async () => {
    const empty = await member();
    const blank = (await empty.get('/report?days=7')).body;
    assert.deepEqual([blank.current.minutes, blank.consistency, blank.series.length], [0, 0, 7]);

    const api = await member();
    for (const back of [0, 1, 2, 10]) await api.post('/activities', session({ day: daysAgo(back) }));
    const week = (await api.get('/report?days=7')).body;
    assert.deepEqual([week.current.minutes, week.previous.minutes, week.engagement.activeDays], [90, 30, 3]);
    assert.equal(week.consistency, 60);
    const month = (await api.get('/report')).body;
    assert.deepEqual([month.series.length, month.byType[0].minutes], [30, 120]);
    const quarter = (await api.get('/report?days=90')).body;
    assert.equal(quarter.series.reduce((sum, item) => sum + item.minutes, 0), 120);
    assert.equal(quarter.series[0].from, quarter.from);
    assert.equal((await api.get('/report?days=5')).status, 400);
    assert.ok(month.community.people >= 1);
  });
});
