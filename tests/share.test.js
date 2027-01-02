import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import supertest from 'supertest';
import { whatsappService } from '../src/services/whatsapp.service.js';
import { ORIGIN, sale, shop, silk, startServer } from './helpers.js';

const pdf = (request) => request.buffer(true).parse((res, done) => {
  const parts = [];
  res.on('data', (part) => parts.push(part));
  res.on('end', () => done(null, Buffer.concat(parts)));
});
const reply = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });

describe('giving an invoice to the customer', () => {
  let server;
  let owner;
  let saree;
  let invoice;

  beforeAll(async () => {
    server = await startServer({ whatsapp: { token: 'wa-secret', phoneId: '555', template: 'invoice_ready', language: 'en' } });
    await server.addUser('owner@shop.test', 'owner');
    owner = await server.signIn('owner@shop.test');
    await owner.put('/settings').send(shop);
    saree = (await owner.post('/sarees').send(silk)).body;
    invoice = (await owner.post('/invoices').send(sale(saree.barcode, { customer: { name: 'Asha', phone: '9876543210' } }))).body;
  }, 60000);
  afterAll(() => server?.stop());
  afterEach(() => vi.unstubAllGlobals());

  const send = (body = { phone: '9876543210' }, id = invoice._id) => owner.post(`/invoices/${id}/whatsapp`).send(body);
  const visitor = (path) => supertest(server.app).get(`/api${path}`);

  test('the PDF needs a login', async () => {
    const { headers, body } = await pdf(owner.get(`/invoices/${invoice._id}/pdf`));
    expect(headers['content-type']).toBe('application/pdf');
    expect(headers['content-disposition']).toBe(`attachment; filename="${invoice.invoice_no.replaceAll('/', '-')}.pdf"`);
    expect(body.subarray(0, 5).toString()).toBe('%PDF-');
    expect((await visitor(`/invoices/${invoice._id}/pdf`)).status).toBe(401);
  });

  test('a long bill and odd values still give a PDF', async () => {
    const manual = (name) => ({ manual: { name, price: 100000 }, qty: 1, discount: 0 });
    const items = Array.from({ length: 60 }, (_, i) => manual(`${'Very long name '.repeat(i % 7)}${i}`.slice(0, 100)));
    const { body } = await owner.post('/invoices').send(sale('', { items, expected_total: 6000000, delivery_state_code: '29',
      customer: { name: 'पूजा', phone: '9876543210', address: 'Long address, '.repeat(17), state_code: '29' } }));
    const file = (await pdf(owner.get(`/invoices/${body._id}/pdf`))).body;
    expect(file.toString('latin1').match(/\/Type \/Page\b/g).length).toBe(4);
  });

  test('the private link opens without a login, until the invoice is cancelled', async () => {
    const [first, second] = await Promise.all([1, 2].map(() => owner.post(`/invoices/${invoice._id}/link`)));
    expect(first.body.link).toBe(second.body.link);
    expect(first.body.link).toMatch(new RegExp(`^${ORIGIN}/api/shared-invoices/[\\w-]{32}$`));
    const path = first.body.link.replace(`${ORIGIN}/api`, '');
    const opened = await pdf(visitor(path));
    expect([opened.status, opened.headers['x-robots-tag'], opened.headers['cache-control']]).toEqual([200, 'noindex, nofollow', 'private, no-store']);
    expect((await visitor(`${path.slice(0, -1)}!`)).status).toBe(404);

    const { body: other } = await owner.post('/invoices').send(sale(saree.barcode));
    const { body: { link } } = await owner.post(`/invoices/${other._id}/link`);
    await owner.post(`/invoices/${other._id}/cancel`).send({ reason: 'Customer returned it' });
    expect((await visitor(link.replace(`${ORIGIN}/api`, ''))).status).toBe(404);
    expect((await owner.post(`/invoices/${other._id}/link`)).body.code).toBe('ALREADY_CANCELLED');
  });

  test('WhatsApp gets the PDF and the template', async () => {
    const fake = vi.fn(async (url) => (url.endsWith('/media') ? reply({ id: 'media-1' }) : reply({ messages: [{ id: 'wamid.1' }] })));
    vi.stubGlobal('fetch', fake);
    const { body } = await send();
    expect(body.messages).toMatchObject([{ phone: '9876543210', message_id: 'wamid.1' }]);
    const [[mediaUrl, media], [url, message]] = fake.mock.calls;
    expect(mediaUrl).toBe('https://graph.facebook.com/v27.0/555/media');
    expect(media.body.get('messaging_product')).toBe('whatsapp');
    expect(media.body.get('file').type).toBe('application/pdf');
    expect(media.headers.authorization).toBe('Bearer wa-secret');
    expect(url).toBe('https://graph.facebook.com/v27.0/555/messages');
    expect(JSON.parse(message.body)).toMatchObject({ to: '919876543210', type: 'template', template: { name: 'invoice_ready', language: { code: 'en' }, components: [
      { type: 'header', parameters: [{ type: 'document', document: { id: 'media-1' } }] },
      { type: 'body', parameters: [{ text: 'Asha' }, { text: invoice.invoice_no }, { text: '₹2,500.00' }] }] } });
  });

  test('the server connects a new number with the PIN, once', async () => {
    const logs = [];
    const logger = Object.fromEntries(['info', 'warn', 'error'].map((level) => [level, (...text) => logs.push([level, text.at(-1)])]));
    const calls = [];
    let status = 'PENDING';
    let refuse = false;
    vi.stubGlobal('fetch', vi.fn(async (url, options) => {
      calls.push([url, options.body]);
      if (url.endsWith('/register') && refuse) return reply({ error: { code: 133005 } }, 400);
      if (url.endsWith('/register')) status = 'CONNECTED';
      return reply(options.method === 'GET' ? { display_phone_number: '+91 90000 00000', status } : { success: true });
    }));
    const start = (pin) => whatsappService({ token: 'wa-secret', phoneId: '555', pin, logger }).connect();
    await start();
    expect(logs.at(-1)).toEqual(['warn', expect.stringContaining('WHATSAPP_PIN')]);
    await start('12ab');
    expect(logs.at(-1)).toEqual(['error', expect.stringContaining('exactly 6 digits')]);
    refuse = true;
    await start('111111');
    expect(logs.at(-1)).toEqual(['error', expect.stringContaining('PIN is wrong')]);
    refuse = false;
    await start('123456');
    expect(calls.at(-1)[0]).toMatch(/graph\.facebook\.com\/v27\.0\/555\/register$/);
    expect(JSON.parse(calls.at(-1)[1])).toEqual({ messaging_product: 'whatsapp', pin: '123456' });
    const count = calls.length;
    await start('123456');
    expect(calls).toHaveLength(count + 1);
    expect(logs.at(-1)).toEqual(['info', 'WhatsApp is connected']);
    await whatsappService({ logger }).connect();
    expect(calls).toHaveLength(count + 1);
    expect(JSON.stringify(logs)).not.toMatch(/wa-secret|123456/);
  });

  test('problems of WhatsApp have clear messages and never show the key', async () => {
    const check = async (result, code) => {
      vi.stubGlobal('fetch', vi.fn(async () => (result instanceof Error ? Promise.reject(result) : result)));
      const { body } = await send();
      expect(body.code).toBe(code);
      expect(JSON.stringify(body)).not.toMatch(/wa-secret/);
    };
    await check(reply({ error: { code: 190 } }, 401), 'WHATSAPP_KEY_WRONG');
    await check(reply({ error: { code: 132001 } }, 404), 'WHATSAPP_TEMPLATE_WRONG');
    await check(reply({ error: { code: 131030 } }, 400), 'WHATSAPP_TEST_NUMBER');
    await check(reply({ error: { code: 999 } }, 500), 'WHATSAPP_FAILED');
    await check(new Error('network'), 'WHATSAPP_NO_ANSWER');
    expect((await send({ phone: '123' })).status).toBe(422);
    expect((await send({})).body.fields[0].field).toBe('phone');
  });

  test('a sale that is not paid has no invoice to send', async () => {
    const { body } = await owner.post('/invoices').send(sale(saree.barcode, { payments: [] }));
    expect((await send(undefined, body._id)).body.code).toBe('NOT_PAID');
  });
});

test('without the WhatsApp account, the settings say so', async () => {
  const server = await startServer();
  await server.addUser('owner@shop.test', 'owner');
  const owner = await server.signIn('owner@shop.test');
  await owner.put('/settings').send(shop);
  expect((await owner.get('/settings')).body.whatsapp_ready).toBe(false);
  const { body: saree } = await owner.post('/sarees').send(silk);
  const { body } = await owner.post('/invoices').send(sale(saree.barcode));
  expect((await owner.post(`/invoices/${body._id}/whatsapp`).send({ phone: '9876543210' })).body.code).toBe('WHATSAPP_NOT_SET_UP');
  await server.stop();
}, 60000);
