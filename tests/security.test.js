import jwt from 'jsonwebtoken';
import supertest from 'supertest';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { ORIGIN, PASSWORD, startServer } from './helpers.js';

let server;
let user;
const good = { login: 'owner@shop.test', password: PASSWORD };

const login = (body, { ip = '1.1.1.1', origin = ORIGIN, app = server.app } = {}) => {
  const request = supertest(app).post('/api/auth/login').set('X-Forwarded-For', ip);
  if (origin) request.set('Origin', origin);
  return request.send(body);
};
const firstBlocked = async (times, body, options) => {
  const app = server.build();
  for (let i = 1; i <= times; i += 1) {
    const { status } = await login(body(i), { app, ip: options(i) });
    if (status === 429) return i;
  }
  return null;
};

beforeAll(async () => {
  server = await startServer();
  user = await server.addUser(good.login, 'owner');
}, 60000);
afterAll(() => server?.stop());

test('NoSQL injection and extra fields are rejected', async () => {
  expect((await login({ login: { $ne: null }, password: { $ne: null } })).status).toBe(422);
  expect((await login({ ...good, role: 'owner' })).status).toBe(422);
  const session = await server.signIn(good.login);
  expect((await session.get('/sarees?search[$ne]=x')).status).toBe(422);
  expect((await session.get('/invoices/%7B%22$ne%22:1%7D')).status).toBe(422);
});

test('requests from other websites are rejected', async () => {
  expect((await login(good, { origin: 'https://evil.test' })).status).toBe(403);
  expect((await login(good, { origin: null })).status).toBe(403);
});

test('password guessing is limited', async () => {
  const wrong = (i) => ({ ...good, password: `wrong${i}` });
  expect(await firstBlocked(10, wrong, () => '2.2.2.2')).toBe(6);
  expect(await firstBlocked(25, (i) => ({ login: `u${i}@a.test`, password: 'wrong' }), () => '3.3.3.3')).toBe(21);
  expect(await firstBlocked(35, wrong, (i) => `4.4.4.${i}`)).toBe(31);
}, 30000);

test('wrong login and wrong password give the same answer', async () => {
  const [a, b] = [await login({ ...good, password: 'x' }), await login({ login: 'no@a.test', password: 'x' })];
  expect([a.status, a.body.message]).toEqual([b.status, b.body.message]);
});

test('unsigned and forged sessions are rejected', async () => {
  const options = { subject: String(user._id), issuer: 'istwa-saree' };
  for (const token of [jwt.sign({ version: 1 }, '', { ...options, algorithm: 'none' }),
    jwt.sign({ version: 1 }, 'y'.repeat(40), options), 'nonsense']) {
    const { status } = await supertest(server.app).get('/api/auth/me').set('Cookie', `session=${token}`);
    expect(status).toBe(401);
  }
});

test('cookie and headers are safe', async () => {
  const { headers } = await login(good, { ip: '5.5.5.5' });
  expect(headers['set-cookie'][0]).toMatch(/HttpOnly; Secure; SameSite=Strict/);
  expect(headers['content-security-policy']).toMatch(/script-src 'self'/);
  expect(headers['x-powered-by']).toBeUndefined();
});

test('broken and oversized requests get clear errors', async () => {
  const send = (raw) => supertest(server.app).post('/api/auth/login').set('Origin', ORIGIN)
    .set('Content-Type', 'application/json').send(raw);
  expect((await send('{bad')).status).toBe(400);
  expect((await send(JSON.stringify({ login: 'a'.repeat(200000) }))).status).toBe(413);
});

test('every API needs a login', async () => {
  for (const url of ['/sarees', '/invoices', '/settings', '/users', '/barcodes/1000000001', '/photos/a.webp']) {
    expect((await supertest(server.app).get(`/api${url}`)).status).toBe(401);
  }
});
