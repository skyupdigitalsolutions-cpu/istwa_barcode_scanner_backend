import { randomUUID } from 'node:crypto';
import supertest from 'supertest';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { phoneScannerService } from '../src/services/phoneScanner.service.js';
import { createOriginCheck } from '../src/utils/allowedOrigin.js';
import { ORIGIN, silk, startServer } from './helpers.js';

let server;
let web;
let staff;
let other;
let barcode;

beforeAll(async () => {
  server = await startServer();
  await server.addUser('9000000001', 'staff');
  await server.addUser('9000000002', 'staff');
  staff = await server.signIn('9000000001');
  other = await server.signIn('9000000002');
  barcode = (await staff.post('/sarees').send(silk)).body.barcode;
  web = server.app.listen(0);
  await new Promise((resolve) => { web.once('listening', resolve); });
}, 60000);
afterAll(async () => {
  web?.closeAllConnections();
  web?.close();
  await server?.stop();
});

const phone = (url, body, token = '') => supertest(server.app).post(`/api/phone/${url}`)
  .set('Origin', ORIGIN).set('X-Phone-Token', token).send(body);
const scanBody = () => ({ barcode, scan_id: randomUUID() });

async function openEvents(id, headers = {}, query = '') {
  const abort = new AbortController();
  const response = await fetch(`http://127.0.0.1:${web.address().port}/api/scanner/${id}/events${query}`,
    { headers: { cookie: staff.cookie, ...headers }, signal: abort.signal });
  const reader = response.body.getReader();
  let text = '';
  const until = async (word) => {
    while (!text.includes(word)) text += new TextDecoder().decode((await reader.read()).value);
    return text;
  };
  return { response, until, close: () => abort.abort() };
}

test('a phone scan reaches the computer once, and missed scans are sent again', async () => {
  const pair = (await staff.post('/scanner').send({ address: ORIGIN })).body;
  expect(pair.link).toBe(`${ORIGIN}/phone`);
  expect(pair.code).toMatch(/^\d{6}$/);
  expect(pair.qr).toMatch(/^<svg/);
  const computer = await openEvents(pair.id);
  await computer.until('"connected":false');

  const { code } = pair;
  const { token } = (await phone('join', { code: `${code.slice(0, 3)} ${code.slice(3)}` })).body;
  await computer.until('event: joined');
  expect((await phone('join', { code })).status).toBe(401);

  const scan = scanBody();
  expect((await phone('scan', scan, token)).body).toEqual({ name: silk.name });
  await phone('scan', scan, token);
  const text = await computer.until('event: scan');
  expect(text.match(/event: scan/g)).toHaveLength(1);
  expect((await phone('scan', { ...scanBody(), barcode: '1999999999' }, token)).body.code).toBe('BARCODE_NOT_FOUND');

  const again = await openEvents(pair.id, { 'last-event-id': '1' });
  await again.until('event: scan');
  computer.close();
  again.close();
  const reopened = await openEvents(pair.id, {}, '?after=1');
  await reopened.until('event: scan');
  reopened.close();
  await expect.poll(async () => (await phone('scan', scanBody(), token)).body.code).toBe('COMPUTER_NOT_READY');
});

test('phones and other users cannot use a connection that is not theirs', async () => {
  const { id, code } = (await staff.post('/scanner').send({ address: ORIGIN })).body;
  expect((await other.get(`/scanner/${id}/events`)).status).toBe(404);
  expect((await phone('scan', scanBody(), 'wrong')).status).toBe(401);
  expect((await supertest(server.app).post('/api/scanner').set('Origin', ORIGIN).send({ address: ORIGIN })).status).toBe(401);
  expect((await staff.post('/scanner').send({ address: 'https://evil.test' })).status).toBe(422);
  const { token } = (await phone('join', { code })).body;
  expect((await supertest(server.app).get('/api/sarees').set('X-Phone-Token', token)).status).toBe(401);
});

test('an old security code stops working', () => {
  let time = 0;
  const scanner = phoneScannerService({ sareeService: {}, isAllowedOrigin: () => true, now: () => time });
  const code = scanner.pair(ORIGIN, 'u').code;
  time = 6 * 60 * 1000;
  expect(() => scanner.join(code)).toThrow(/wrong or too old/);
});

test('phones on the shop Wi-Fi are allowed only on your own computer, not on the live system', () => {
  const dev = createOriginCheck({ appOrigin: 'http://localhost:5173', env: 'development' });
  const live = createOriginCheck({ appOrigin: ORIGIN, env: 'production' });
  expect([dev('https://192.168.1.7:5174'), dev('https://evil.test'), dev(undefined), dev('https://192.168.1.7.evil.test')])
    .toEqual([true, false, false, false]);
  expect([live(ORIGIN), live('https://192.168.1.7:5174')]).toEqual([true, false]);
});

test('guessing the security code is stopped', async () => {
  const guess = (i, ip) => supertest(server.app).post('/api/phone/join').set('Origin', ORIGIN)
    .set('X-Forwarded-For', ip).send({ code: String(i).padStart(6, '0') });
  const one = [];
  for (let i = 0; i < 10; i += 1) one.push((await guess(i, '9.9.9.9')).status);
  expect(one.indexOf(429)).toBe(8);
  const many = [];
  for (let i = 0; i < 45; i += 1) many.push((await guess(i, `8.8.8.${i}`)).status);
  expect(many).toContain(429);
});
