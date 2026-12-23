import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PASSWORD, session, startApi } from './helper.js';

const { client, member } = startApi();

describe('auth', () => {
  it('reports health', async () => {
    assert.deepEqual((await client().get('/health')).body, { status: 'ok' });
  });

  it('registers with an httpOnly cookie and hides secrets', async () => {
    const api = client();
    const { status, body, setCookie } = await api.post('/auth/register', { name: '  Asha Rao ', email: ' Asha@Example.com ', password: PASSWORD });
    assert.equal(status, 201);
    assert.equal(body.user.email, 'asha@example.com');
    assert.equal(body.user.name, 'Asha Rao');
    assert.match(setCookie, /HttpOnly/);
    assert.match(setCookie, /SameSite=Lax/);
    assert.ok(!JSON.stringify(body).match(/password|tokenVersion|learned/i));
    assert.equal((await api.get('/me')).status, 200);
  });

  it('rejects bad registrations field by field', async () => {
    const api = client();
    const { status, body } = await api.post('/auth/register', { name: 'A', email: 'nope', password: 'short' });
    assert.equal(status, 400);
    assert.deepEqual(Object.keys(body.fields).sort(), ['email', 'name', 'password']);
    assert.equal((await api.post('/auth/register', { name: 'Asha', email: 'z@example.com', password: 'é'.repeat(40) })).status, 400);
    assert.equal((await api.post('/auth/register', { name: 'Asha', email: 'z@example.com', password: PASSWORD, timezone: 'Mars/Base' })).status, 400);
    assert.equal((await api.post('/auth/register')).status, 400);
  });

  it('allows one account per email even when requests race', async () => {
    const details = { name: 'Twin', email: 'twin@example.com', password: PASSWORD };
    const results = await Promise.all(Array.from({ length: 5 }, () => client().post('/auth/register', details)));
    assert.deepEqual(results.map(({ status }) => status).sort(), [201, 409, 409, 409, 409]);
  });

  it('logs in, logs out and gives the same answer for unknown emails and wrong passwords', async () => {
    const owner = await member();
    const api = client();
    assert.equal((await api.post('/auth/login', { email: owner.email.toUpperCase(), password: PASSWORD })).status, 200);
    assert.equal((await api.post('/auth/logout')).status, 204);
    assert.equal((await api.get('/me')).status, 401);
    const wrong = await api.post('/auth/login', { email: owner.email, password: 'wrong-password' });
    const unknown = await api.post('/auth/login', { email: 'ghost@example.com', password: 'wrong-password' });
    assert.equal(wrong.status, 401);
    assert.deepEqual(wrong.body, unknown.body);
  });

  it('refuses operator injection', async () => {
    const { status } = await client().post('/auth/login', { email: { $gt: '' }, password: { $gt: '' } });
    assert.equal(status, 400);
  });

  it('refuses missing, forged and malformed sessions on every private route', async () => {
    const routes = ['/me', '/activities', '/goals', '/challenges', '/challenges/move-150/standings', '/progress', '/recommendations', '/leaderboard', '/report'];
    const unsigned = `${Buffer.from('{"alg":"none"}').toString('base64url')}.${Buffer.from('{"sub":"1","v":0}').toString('base64url')}.`;
    for (const cookie of ['', 'stride_session=garbage', `stride_session=${unsigned}`]) {
      const api = client();
      api.setCookie(cookie);
      for (const route of routes) assert.equal((await api.get(route)).status, 401, route);
    }
  });

  it('handles malformed JSON, oversized bodies and unknown routes', async () => {
    const api = await member();
    assert.equal((await api.post('/auth/login', '{bad')).status, 400);
    assert.equal((await api.post('/auth/login', { email: 'x'.repeat(30000) })).status, 413);
    assert.equal((await api.get('/nope')).status, 404);
  });
});

describe('profile', () => {
  it('updates allowed fields only', async () => {
    const api = await member();
    const { status, body } = await api.patch('/me', {
      name: 'New Name', avatar: 'm3', focus: 'strength', experience: 'advanced', weightKg: 72.5, likes: ['yoga', 'yoga', 'running'], timezone: 'Europe/London', onboarded: true, points: 99999, email: 'hacked@example.com', stats: { points: 5 },
    });
    assert.equal(status, 200);
    assert.deepEqual(body.user.likes, ['yoga', 'running']);
    assert.equal(body.user.points, 0);
    assert.equal(body.user.email, api.email);
    assert.equal(body.user.onboarded, true);
  });

  it('rejects bad values', async () => {
    const api = await member();
    for (const change of [{ avatar: 'x9' }, { weightKg: 5 }, { weightKg: '70' }, { likes: ['chess'] }, { focus: 'luck' }, { timezone: 'Nowhere' }, { name: ' ' }]) {
      assert.equal((await api.patch('/me', change)).status, 400, JSON.stringify(change));
    }
  });

  it('changes the password and signs out other devices', async () => {
    const api = await member();
    const phone = client();
    await phone.post('/auth/login', { email: api.email, password: PASSWORD });
    assert.equal((await api.put('/me/password', { currentPassword: 'wrong', newPassword: 'brand-new-pass' })).status, 400);
    assert.equal((await api.put('/me/password', { currentPassword: PASSWORD, newPassword: 'short' })).status, 400);
    assert.equal((await api.put('/me/password', { currentPassword: PASSWORD, newPassword: 'brand-new-pass' })).status, 204);
    assert.equal((await api.get('/me')).status, 200);
    assert.equal((await phone.get('/me')).status, 401);
    assert.equal((await phone.post('/auth/login', { email: api.email, password: PASSWORD })).status, 401);
    assert.equal((await phone.post('/auth/login', { email: api.email, password: 'brand-new-pass' })).status, 200);
  });

  it('deletes the account and its data after a password check', async () => {
    const api = await member();
    await api.post('/activities', session());
    assert.equal((await api.delete('/me', { password: 'wrong' })).status, 400);
    assert.equal((await api.delete('/me', { password: PASSWORD })).status, 204);
    assert.equal((await api.get('/me')).status, 401);
    assert.equal((await api.post('/auth/login', { email: api.email, password: PASSWORD })).status, 401);
    const other = await member();
    assert.equal((await other.get('/leaderboard')).body.items.length, 0);
  });
});
