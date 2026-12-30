import { randomUUID } from 'node:crypto';
import { mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import argon2 from 'argon2';
import { MongoMemoryReplSet, MongoMemoryServer } from 'mongodb-memory-server';
import supertest from 'supertest';
import { createApp } from '../src/app.js';
import { connectDatabase, prepareDatabase } from '../src/config/database.js';
import { createContainer } from '../src/container.js';
import { userRepository } from '../src/repositories/user.repository.js';
import { createLogger } from '../src/utils/logger.js';

export const ORIGIN = 'https://shop.test';
export const PASSWORD = 'correct horse battery';

export const shop = { name: 'ISTWA Saree', address: '1 Main Road, Pune', gstin: '27AAPFU0939F1ZV',
  state_code: '27', invoice_prefix: 'IST', gst_rates: [500, 1800], max_discount_bp: 1000,
  label_size: 'md', invoice_paper: 'a4' };
export const silk = { name: 'Kanchipuram Silk', sku: 'KS-1', price: 250000, hsn: '5007', gst_bp: 500 };

export async function startServer({ single = false } = {}) {
  const mongo = single ? await MongoMemoryServer.create()
    : await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  const { client, db, hasTransactions } = await connectDatabase({ mongoUri: mongo.getUri(), dbName: 'test' });
  await prepareDatabase(db);
  const config = { env: 'production', jwtSecret: 'x'.repeat(40), appOrigin: ORIGIN, secureCookie: true, trustProxy: 1,
    photoDir: await mkdtemp(path.join(os.tmpdir(), 'istwa-')), frontendDir: null };
  const logger = createLogger('test');
  const build = () => createApp({ config, logger, container: createContainer({ client, db, hasTransactions, config, logger }) });

  const addUser = async (login, role) => userRepository(db).insert({ name: login, login, role,
    password_hash: await argon2.hash(PASSWORD), active: true, token_version: 1,
    created_at: new Date(), updated_at: new Date() });

  const app = build();
  const signIn = async (login, password = PASSWORD) => {
    const response = await supertest(app).post('/api/auth/login').set('Origin', ORIGIN).send({ login, password });
    const cookie = response.headers['set-cookie']?.[0].split(';')[0];
    const call = (method) => (url) => supertest(app)[method](`/api${url}`).set('Origin', ORIGIN).set('Cookie', cookie);
    return { response, cookie, get: call('get'), post: call('post'), put: call('put'), patch: call('patch') };
  };
  const stop = async () => {
    await client.close();
    await mongo.stop();
  };
  return { app, build, db, addUser, signIn, stop };
}

export const sale = (barcode, extra = {}) => ({ request_id: randomUUID(), customer: {},
  items: [{ barcode, qty: 1, discount: 0 }], expected_total: 250000, ...extra });
