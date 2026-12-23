import { randomUUID } from 'node:crypto';
import { after, before } from 'node:test';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { config } from '../src/config.js';
import { addDays, todayIn } from '../src/lib/dates.js';

export const TIMEZONE = 'Asia/Kolkata';
export const today = () => todayIn(TIMEZONE);
export const daysAgo = (count) => addDays(today(), -count);
export const PASSWORD = 'correct-horse-9';

export const startApi = (options = {}) => {
  let server;
  let base;

  before(async () => {
    await mongoose.connect(config.MONGODB_URI, { dbName: `stride_test_${randomUUID().slice(0, 8)}` });
    await Promise.all(Object.values(mongoose.models).map((Model) => Model.init()));
    server = createApp({ loginLimit: 1000, registerLimit: 1000, userLimit: 10000, ...options }).listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    base = `http://127.0.0.1:${server.address().port}/api`;
  });

  after(async () => {
    server.closeAllConnections();
    server.close();
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  const client = () => {
    let cookie = '';
    const call = async (method, path, body, headers = {}) => {
      const response = await fetch(base + path, {
        method,
        headers: { cookie, ...(body !== undefined && { 'content-type': 'application/json' }), ...headers },
        body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
      });
      const setCookie = response.headers.getSetCookie()[0];
      if (setCookie) cookie = setCookie.split(';')[0];
      const text = await response.text();
      return { status: response.status, body: text ? JSON.parse(text) : null, setCookie, headers: response.headers };
    };
    return {
      call,
      get: (path) => call('GET', path),
      post: (path, body) => call('POST', path, body),
      put: (path, body) => call('PUT', path, body),
      patch: (path, body) => call('PATCH', path, body),
      delete: (path, body) => call('DELETE', path, body),
      getCookie: () => cookie,
      setCookie: (value) => {
        cookie = value;
      },
    };
  };

  const member = async (name = 'Test Runner') => {
    const api = client();
    const email = `${randomUUID()}@example.com`;
    const { body } = await api.post('/auth/register', { name, email, password: PASSWORD, timezone: TIMEZONE });
    return Object.assign(api, { email, user: body.user });
  };

  return { client, member };
};

export const session = (overrides = {}) => ({ type: 'walking', intensity: 'moderate', minutes: 30, day: today(), ...overrides });
