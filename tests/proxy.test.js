import express from 'express';
import supertest from 'supertest';
import { expect, test } from 'vitest';
import { trustedProxy } from '../src/middleware/trustedProxy.js';

const SECRET = 's'.repeat(40);
const createServer = (secret) => {
  const app = express();
  app.use(trustedProxy(secret));
  app.get('/{*page}', (req, res) => res.json({ ip: req.ip }));
  app.use((error, req, res, next) => res.status(error.status ?? 500).end());
  return supertest(app);
};

test('with a secret, only the website can use the server', async () => {
  const server = createServer(SECRET);
  expect((await server.get('/sarees')).status).toBe(403);
  expect((await server.get('/sarees').set('X-Proxy-Secret', 'wrong')).status).toBe(403);
  expect((await server.get('/health')).status).toBe(200);
  const { body } = await server.get('/sarees').set('X-Proxy-Secret', SECRET).set('X-Client-IP', '9.8.7.6');
  expect(body.ip).toBe('9.8.7.6');
});

test('without a secret, a sent visitor address is ignored', async () => {
  const { status, body } = await createServer(null).get('/sarees').set('X-Client-IP', '9.8.7.6');
  expect(status).toBe(200);
  expect(body.ip).not.toBe('9.8.7.6');
});
