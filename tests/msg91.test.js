import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import supertest from 'supertest';
import { msg91Service } from '../src/services/msg91.service.js';
import { ORIGIN, sale, shop, silk, startServer } from './helpers.js';

const reply = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });
const LIVE = ORIGIN;

describe('WhatsApp through MSG91', () => {
  let server;
  let owner;
  let invoice;
  beforeAll(async () => {
    server = await startServer({ whatsapp: { template: 'invoice_ready', language: 'en' }, msg91: { authkey: 'key-secret', number: '+91 90000 00000' }, appOrigin: LIVE });
    await server.addUser('owner@shop.test', 'owner');
    owner = await server.signIn('owner@shop.test');
    await owner.put('/settings').send(shop);
    const saree = (await owner.post('/sarees').send(silk)).body;
    invoice = (await owner.post('/invoices').send(sale(saree.barcode, { customer: { name: 'Asha', phone: '9876543210' } }))).body;
  }, 60000);
  afterAll(() => server?.stop());
  afterEach(() => vi.unstubAllGlobals());
  const send = () => owner.post(`/invoices/${invoice._id}/whatsapp`).send({ phone: '9876543210' });

  test('sends the template with a link that opens the PDF', async () => {
    const fake = vi.fn(async () => reply({ status: 'success', hasError: false, data: 'Message submitted successfully', request_id: 'req-1' }));
    vi.stubGlobal('fetch', fake);
    expect((await owner.get('/settings')).body.whatsapp_ready).toBe(true);
    const { body } = await send();
    expect(body.messages).toMatchObject([{ phone: '9876543210', message_id: 'req-1' }]);
    const [[url, options]] = fake.mock.calls;
    expect(url).toBe('https://control.msg91.com/api/v5/whatsapp/whatsapp-outbound-message/bulk/');
    expect(options.headers.authkey).toBe('key-secret');
    const message = JSON.parse(options.body);
    expect(message).toMatchObject({ integrated_number: '919000000000', content_type: 'template', payload: { messaging_product: 'whatsapp', type: 'template',
      template: { name: 'invoice_ready', language: { code: 'en', policy: 'deterministic' }, namespace: null } } });
    const [{ to, components }] = message.payload.template.to_and_components;
    expect(to).toEqual(['919876543210']);
    expect(components).toMatchObject({ header_1: { type: 'document', filename: expect.stringMatching(/\.pdf$/) },
      body_1: { type: 'text', value: 'Asha' }, body_2: { value: invoice.invoice_no }, body_3: { value: '₹2,500.00' } });
    expect(components.header_1.value).toMatch(new RegExp(`^${LIVE}/api/shared-invoices/[\\w-]{32}/.+\\.pdf$`));
    vi.unstubAllGlobals();
    const opened = await supertest(server.app).get(components.header_1.value.replace(LIVE, ''));
    expect([opened.status, opened.headers['content-type']]).toEqual([200, 'application/pdf']);
  });

  test('refusals are clear and never show the key', async () => {
    const check = async (result, code, text) => {
      vi.stubGlobal('fetch', vi.fn(async () => (result instanceof Error ? Promise.reject(result) : result)));
      const { body } = await send();
      expect(body.code).toBe(code);
      expect(body.message).toMatch(text);
      expect(body.message).not.toContain('key-secret');
    };
    await check(reply({ status: 'fail', hasError: true, errors: 'Unauthorized' }, 401), 'WHATSAPP_KEY_WRONG', /IP security/);
    await check(reply({ status: 'fail', hasError: true, errors: 'Template not found for key-secret' }), 'WHATSAPP_FAILED', /Template not found/);
    await check(new Error('network'), 'WHATSAPP_NO_ANSWER', /logs in MSG91/);
  });
});

test('the log says at the start whether MSG91 works', async () => {
  const logs = [];
  const logger = Object.fromEntries(['info', 'warn', 'error'].map((level) => [level, (...text) => logs.push([level, text.at(-1)])]));
  const service = (origin = LIVE) => msg91Service({ authkey: 'key-secret', number: '9000000000', template: 'invoice_ready', otpTemplate: 'login_code', language: 'en', appOrigin: origin, logger });
  const start = async (body, status) => {
    vi.stubGlobal('fetch', vi.fn(async () => reply(body, status)));
    await service().connect();
    return logs.at(-2);
  };
  const template = (status) => ({ status: 'success', data: ['invoice_ready', 'login_code'].map((name) => ({ name, languages: [{ language: 'en', status }] })) });
  expect(await start(template('APPROVED'))).toEqual(['info', 'WhatsApp is connected through MSG91']);
  expect(await start(template('PENDING'))).toEqual(['warn', expect.stringContaining('not approved yet')]);
  expect(await start({ status: 'success', data: [] })).toEqual(['warn', expect.stringContaining('was not found')]);
  expect(logs.at(-1)[1]).toMatch(/Forgot password.*login_code/);
  await start({ errors: 'Unauthorized' }, 401);
  expect(logs.at(-1)).toEqual(['error', expect.stringContaining('MSG91_AUTHKEY')]);
  await expect(service('http://localhost:5173').sendPdf({ phone: '9876543210', fileName: 'a.pdf', values: [], getLink: async () => 'http://localhost:5173/a.pdf' })).rejects.toThrow(/live website/);
  vi.unstubAllGlobals();
});
