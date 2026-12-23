import assert from 'node:assert/strict';
import { it } from 'node:test';
import { PASSWORD, startApi } from './helper.js';

const { client, member } = startApi({ loginLimit: 3, emailLimit: 6, userLimit: 5 });

it('locks one email after repeated failures without locking others', async () => {
  const [first, second] = [await member(), await member()];
  for (let attempt = 0; attempt < 3; attempt += 1) {
    assert.equal((await client().post('/auth/login', { email: first.email, password: 'wrong' })).status, 401);
  }
  assert.equal((await client().post('/auth/login', { email: first.email, password: PASSWORD })).status, 429);
  assert.equal((await client().post('/auth/login', { email: second.email, password: PASSWORD })).status, 200);
});

it('locks an email even when the caller forges its address', async () => {
  const { email } = await member();
  const statuses = [];
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const { status } = await client().call('POST', '/auth/login', { email, password: 'wrong' }, { 'x-forwarded-for': `10.0.0.${attempt}` });
    statuses.push(status);
  }
  assert.deepEqual(statuses, [401, 401, 401, 401, 401, 401, 429, 429]);
});

it('does not let one address lock the owner out', async () => {
  const { email } = await member();
  for (let attempt = 0; attempt < 10; attempt += 1) await client().post('/auth/login', { email, password: 'wrong' });
  const owner = await client().call('POST', '/auth/login', { email, password: PASSWORD }, { 'x-forwarded-for': '10.0.1.1' });
  assert.equal(owner.status, 200);
});

it('limits each member separately', async () => {
  const [busy, calm] = [await member(), await member()];
  const statuses = [];
  for (let call = 0; call < 6; call += 1) statuses.push((await busy.get('/me')).status);
  assert.deepEqual(statuses, [200, 200, 200, 200, 200, 429]);
  assert.equal((await calm.get('/me')).status, 200);
});
