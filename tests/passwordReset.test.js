import { afterAll, afterEach, beforeAll, expect, test, vi } from 'vitest';
import supertest from 'supertest';
import { ORIGIN, PASSWORD, startServer } from './helpers.js';

const NEW = 'lotus pond sunrise';
let server;
let sent;
let ip = 0;

beforeAll(async () => {
  server = await startServer({ whatsapp: { template: 'invoice_ready', otpTemplate: 'login_code', language: 'en' }, msg91: { authkey: 'key-secret', number: '919000000000' } });
  await server.addUser('owner@shop.test', 'owner');
  await server.addUser('9876543210', 'staff');
  await server.addUser('nophone@shop.test', 'staff');
}, 60000);
afterAll(() => server?.stop());
afterEach(() => vi.unstubAllGlobals());

const listen = () => {
  sent = [];
  vi.stubGlobal('fetch', vi.fn(async (_url, { body }) => {
    sent.push(JSON.parse(body).payload.template);
    return { ok: true, status: 200, json: async () => ({ status: 'success', hasError: false, request_id: 'r' }) };
  }));
};
// Each call comes from another address, so the limits for one address do not disturb.
const post = (path, body, address = `10.0.0.${ip += 1}`) => supertest(server.app).post(`/api/auth/${path}`).set('Origin', ORIGIN).set('X-Forwarded-For', address).send(body);
const change = (login, values) => server.db.collection('password_resets').updateOne({ }, { $set: values });
const waitForCode = async () => {
  await vi.waitFor(() => expect(sent).toHaveLength(1));
  return sent[0].to_and_components[0].components.body_1.value;
};
const older = { sent_at: new Date(Date.now() - 2 * 60 * 1000) };

test('a code from WhatsApp sets a new password, once, and logs out other devices', async () => {
  listen();
  const login = '9876543210';
  const before = await server.signIn(login);
  expect((await before.get('/auth/me')).status).toBe(200);
  expect((await post('forgot-password', { login })).status).toBe(204);
  const code = await waitForCode();
  expect(code).toMatch(/^\d{6}$/);
  expect(sent[0]).toMatchObject({ name: 'login_code', to_and_components: [{ to: ['919876543210'], components: { button_1: { subtype: 'url', type: 'text', value: code } } }] });
  expect(JSON.stringify(await server.db.collection('password_resets').find().toArray())).not.toContain(code);

  // A second click sends nothing new, and the code still works.
  await post('forgot-password', { login });
  expect((await post('reset-password', { login, code, new_password: 'short' })).body.fields[0].field).toBe('new_password');
  const wrong = code === '000000' ? '111111' : '000000';
  expect((await post('reset-password', { login, code: wrong, new_password: NEW })).body.fields[0].field).toBe('code');
  expect((await post('reset-password', { login: 'owner@shop.test', code, new_password: NEW })).status).toBe(422);
  expect((await post('reset-password', { login, code, new_password: NEW })).status).toBe(204);
  expect((await post('reset-password', { login, code, new_password: NEW })).status).toBe(422);
  expect(sent).toHaveLength(1);
  expect((await before.get('/auth/me')).status).toBe(401);
  expect((await post('login', { login, password: PASSWORD })).status).toBe(401);
  expect((await post('login', { login, password: NEW })).status).toBe(200);
});

test('old codes and too many tries do not work', async () => {
  const login = '9876543210';
  await change(login, older);
  listen();
  await post('forgot-password', { login });
  let code = await waitForCode();
  await change(login, { expires_at: new Date(Date.now() - 1000) });
  expect((await post('reset-password', { login, code, new_password: NEW })).status).toBe(422);

  await change(login, older);
  listen();
  await post('forgot-password', { login });
  code = await waitForCode();
  const wrong = code === '000000' ? '111111' : '000000';
  await Promise.all(Array.from({ length: 5 }, () => post('reset-password', { login, code: wrong, new_password: NEW })));
  expect((await post('reset-password', { login, code, new_password: NEW })).status).toBe(422);

  await change(login, { ...older, sent: 5 });
  listen();
  await post('forgot-password', { login });
  await new Promise((done) => { setTimeout(done, 300); });
  expect(sent).toHaveLength(0);
});

test('nobody can find out which logins exist', async () => {
  listen();
  for (const login of ['nobody@shop.test', 'nophone@shop.test']) {
    const { status, text } = await post('forgot-password', { login });
    expect([status, text]).toEqual([204, '']);
  }
  await new Promise((done) => { setTimeout(done, 300); });
  expect(sent).toHaveLength(0);
  const answers = await Promise.all(['nobody@shop.test', 'nophone@shop.test'].map(async (login) => (await post('reset-password', { login, code: '123456', new_password: NEW })).body));
  expect(answers[0].message).toBe(answers[1].message);
});

test('an email login uses its WhatsApp number', async () => {
  const owner = await server.signIn('owner@shop.test');
  const me = (await owner.get('/users')).body.find((user) => user.login === 'owner@shop.test');
  const values = { name: 'Owner', login: me.login, role: 'owner', active: true, password: '' };
  expect((await owner.put(`/users/${me._id}`).send({ ...values, phone: '123' })).status).toBe(422);
  expect((await owner.put(`/users/${me._id}`).send({ ...values, phone: '9000000005' })).body.phone).toBe('9000000005');
  listen();
  await post('forgot-password', { login: 'OWNER@shop.test ' });
  await waitForCode();
  expect(sent[0].to_and_components[0].to).toEqual(['919000000005']);
  expect((await owner.put(`/users/${me._id}`).send({ ...values, phone: '' })).body.phone).toBeNull();
});

test('one address cannot ask for many codes', async () => {
  listen();
  const answers = [];
  for (let index = 0; index < 11; index += 1) answers.push((await post('forgot-password', { login: `x${index}@shop.test` }, '10.9.9.9')).status);
  expect(answers.at(-1)).toBe(429);
});

test('without MSG91 the page says so', async () => {
  const plain = await startServer();
  const { status, body } = await supertest(plain.app).post('/api/auth/forgot-password').set('Origin', ORIGIN).send({ login: 'a@shop.test' });
  expect([status, body.code]).toEqual([503, 'RESET_NOT_SET_UP']);
  await plain.stop();
}, 60000);
