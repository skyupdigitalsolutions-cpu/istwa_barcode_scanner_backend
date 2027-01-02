import { randomUUID } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { ObjectId } from 'mongodb';
import { gstRateFor, indianToday, settingsSchema, documentTitle } from '#shared';
import { chooseReader } from '../src/utils/receiptReaders.js';
import { invoiceNumber } from '../src/utils/invoiceNumber.js';
import { sale, shop, silk, startServer } from './helpers.js';

const today = indianToday();
// What the AI service answers for the Reena Tex invoice.
const line = (name, pieces, price, fabric = '') => ({ name, fabric, hsn: '540752', pieces, price });
const answer = { supplier: 'REENA TEX', invoice_no: '26-27/472', date: '2026-12-26', gst_percent: 5, total_pieces: 68, amount_before_gst: 39220,
  rows: [line('Kubru Chceked', 13, 570), line('Maha Pattu', 17, 520, 'Silk'), line('Kubru Pattu', 5, 390, 'Silk'), line('Tissue Pick', 5, 820, 'Tissue'),
    line('Rapier Soft Silks', 6, 720, 'Silk'), line('Rapier Soft Silks', 2, 720, 'Silk'), line('Riya Soft', 8, 600), line('Maha Checked', 6, 570), line('Soft Silk', 6, 490, 'Silk')] };
const reply = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });
const text = (value) => reply({ status: 'completed', output: [{ type: 'reasoning', summary: [] }, { type: 'message', content: [{ type: 'output_text', text: value }] }] });
const says = (value) => text(JSON.stringify(value));

describe.each([['replica set', false], ['normal MongoDB on one computer', true]])('receipts: %s', (_name, single) => {
  let server;
  let owner;
  let photo;

  beforeAll(async () => {
    server = await startServer({ single, receipt: { provider: 'openai', apiKey: 'sk-test', model: 'gpt-6.2-sol' } });
    await server.addUser('owner@shop.test', 'owner');
    owner = await server.signIn('owner@shop.test');
    await owner.put('/settings').send(shop);
    photo = await sharp({ create: { width: 3000, height: 4000, channels: 3, background: '#fff' } }).jpeg().toBuffer();
  }, 60000);
  afterAll(() => server?.stop());
  afterEach(() => vi.unstubAllGlobals());

  const read = (file = photo) => owner.post('/purchases/receipt').attach('receipt', file, 'bill.jpg');
  const stub = (result) => {
    const fake = vi.fn(async () => (result instanceof Error ? Promise.reject(result) : result));
    vi.stubGlobal('fetch', fake);
    return fake;
  };
  const row = (extra) => ({ name: 'Maha Pattu', fabric: 'Silk', region: 'Banaras', hsn: '540752', qty: 17, price: 52000, ...extra });
  const receive = (extra) => owner.post('/purchases/receive').send({ id: randomUUID(), date: today, supplier: 'REENA TEX', invoice_no: randomUUID(), rows: [row()], ...extra });

  test('a receipt becomes rows in our own form, and nothing is saved yet', async () => {
    const fake = stub(says(answer));
    const { body } = await read();
    expect(body).toMatchObject({ supplier: 'REENA TEX', invoice_no: '26-27/472', date: '2026-12-26', gst_percent: 5, total_pieces: 68, amount: 3922000 });
    expect(body.rows).toHaveLength(8);
    expect(body.rows[4]).toMatchObject({ name: 'Rapier Soft Silks', qty: 8, price: 72000, lines: 2, saree: null });
    expect(body.rows.reduce((sum, r) => sum + r.qty * r.price, 0)).toBe(body.amount);
    expect(await server.db.collection('sarees').countDocuments()).toBe(0);
    const [url, { headers, body: sent }] = fake.mock.calls[0];
    expect(url).toBe('https://api.openai.com/v1/responses');
    expect(headers.authorization).toBe('Bearer sk-test');
    const request = JSON.parse(sent);
    expect(request).toMatchObject({ store: false, reasoning: { effort: 'low' }, text: { format: { type: 'json_schema', strict: true } } });
    const [image] = request.input[0].content;
    expect(image.type).toBe('input_image');
    expect((await sharp(Buffer.from(image.image_url.split(',')[1], 'base64')).metadata()).height).toBe(2400);
  });

  test('a PDF is sent as a PDF, other files are refused', async () => {
    const fake = stub(says(answer));
    expect((await read(Buffer.from('%PDF-1.7 test'))).status).toBe(200);
    expect(JSON.parse(fake.mock.calls[0][1].body).input[0].content[0]).toMatchObject({ type: 'input_file', filename: 'receipt.pdf', file_data: expect.stringMatching(/^data:application\/pdf;base64,/) });
    expect((await read(Buffer.from('<svg onload="x"/>'))).status).toBe(422);
    expect((await owner.post('/purchases/receipt')).status).toBe(422);
  });

  test('unclear values stay empty instead of being guessed', async () => {
    stub(says({ ...answer, date: '2999-01-01', gst_percent: 0, total_pieces: 0, amount_before_gst: 0, rows: [line('X', 2.5, 0), { ...line('', 0, 0) }, { ...line('Y', 1, 10), hsn: '12' }] }));
    const { body } = await read();
    expect(body).toMatchObject({ date: '', total_pieces: null, amount: null });
    expect(body.rows).toMatchObject([{ name: 'X', qty: null, price: null }, { name: 'Y', hsn: '' }]);
  });

  test('problems of the AI service have clear messages and never show the key', async () => {
    const check = async (result, code) => {
      stub(result);
      const { body } = await read();
      expect(body.code).toBe(code);
      expect(JSON.stringify(body)).not.toMatch(/sk-test/);
    };
    await check(reply({ error: { code: 'invalid_api_key', message: 'Incorrect API key provided: sk-test' } }, 401), 'RECEIPT_KEY_WRONG');
    await check(reply({ error: { type: 'rate_limit_error' } }, 429), 'RECEIPT_SERVICE_BUSY');
    await check(reply({ error: { type: 'insufficient_quota', code: 'credit_balance_exhausted' } }, 429), 'RECEIPT_NO_CREDIT');
    await check(reply({ error: { code: 'model_not_found' } }, 404), 'RECEIPT_MODEL_WRONG');
    await check(reply({ error: { type: 'invalid_request_error' } }, 400), 'RECEIPT_SERVICE_FAILED');
    await check(new Error('network'), 'RECEIPT_SERVICE_BUSY');
    await check(says({ ...answer, rows: [] }), 'RECEIPT_NOT_READ');
    await check(reply({ status: 'completed', output: [{ type: 'message', content: [{ type: 'refusal', refusal: 'No' }] }] }), 'RECEIPT_NOT_READ');
    await check(reply({ status: 'incomplete', output: [{ type: 'message', content: [{ type: 'output_text', text: '{"rows"' }] }] }), 'RECEIPT_NOT_READ');
  });

  test('saving creates sarees with barcode, price and stock, and adds to sarees that exist', async () => {
    const { body } = await receive({ rows: [row({ region: 'Gadwal' }), row({ name: 'Riya', fabric: 'Cotton', hsn: '', qty: 8, price: 60000 })] });
    expect(body.results.map((r) => [r.saree.barcode, r.saree.stock, r.saree.price, r.is_new])).toEqual([['IST-SIL-001', 17, 52000, true], ['IST-COT-001', 8, 60000, true]]);

    expect(body.results.map((r) => r.saree.region)).toEqual(['Gadwal', 'Banaras']);
    stub(says(answer));
    const found = (await read()).body.rows[1].saree;
    expect(found.barcode).toBe('IST-SIL-001');
    const second = (await receive({ rows: [row({ saree_id: found._id, fabric: '', region: '', qty: 3, price: 55000 })] })).body.results[0];
    expect(second).toMatchObject({ is_new: false, qty: 3, old_selling_price: 52000, saree: { stock: 20, price: 55000, purchase_price: 55000 } });
    expect((await owner.get('/purchases')).body.total).toBe(3);
  });

  test('the fabric is filled from the name, from earlier choices and from the HSN code', async () => {
    const fabrics = async (rows) => (await read(stub(says({ ...answer, rows })) && photo)).body.rows.map((r) => [r.fabric, r.fabric_from]);
    const rows = [line('Kubru Pattu', 1, 10), line('Rapier Soft Silks', 1, 11), line('Tissue Pick', 1, 12), line('Maha Checked', 1, 13),
      { ...line('Plain', 1, 14), hsn: '520811' }, { ...line('No code', 1, 15), hsn: '' }, line('Named', 1, 16, 'Linen')];
    const others = [['Cotton', 'hsn'], ['', null], ['Linen', 'receipt']];
    const named = [['Silk', 'name'], ['Silk', 'name'], ['Tissue', 'name']];
    expect(await fabrics(rows)).toEqual([...named, ['Polyester', 'hsn'], ...others]);
    await receive({ rows: [row({ name: 'Riya Soft', fabric: 'Georgette', price: 60000 })] });
    expect(await fabrics(rows)).toEqual([...named, ['Georgette', 'before'], ...others]);
  });

  test('the GST of a receipt is saved with the purchase', async () => {
    expect((await receive({ rows: [row({ region: '' })] })).body.fields).toEqual([{ field: 'rows.0.region', message: 'Region is required' }]);
    const before = (await owner.get(`/reports?from=${today}&to=${today}`)).body.purchases;
    const latest = async () => (await owner.get('/purchases')).body.rows[0];
    const { body } = await receive({ gst_bp: 500, rows: [row({ name: 'With GST' })] });
    expect(body.results[0].saree).toMatchObject({ purchase_price: 52000, price: 52000 });
    expect(await latest()).toMatchObject({ name: 'With GST', price: 52000, qty: 17, gst_bp: 500, gst: 44200 });
    const after = (await owner.get(`/reports?from=${today}&to=${today}`)).body.purchases;
    expect([after.amount - before.amount, after.gst - before.gst]).toEqual([17 * 52000 + 44200, 44200]);

    // The GST can also be part of the cost. The purchase keeps the price of the receipt.
    const costly = (await receive({ gst_bp: 500, add_gst: true, rows: [row({ name: 'GST in cost' })] })).body.results[0].saree;
    expect(costly).toMatchObject({ purchase_price: 54600, price: 54600 });
    expect(await latest()).toMatchObject({ name: 'GST in cost', price: 52000, gst: 44200 });
    // Scanned today, but the bill is from last month: named, not counted.
    await receive({ date: '2026-07-01', gst_bp: 500, rows: [row({ name: 'Old bill' })] });
    const report = (await owner.get(`/reports?from=${today}&to=${today}`)).body.purchases;
    expect(report.other_dates).toMatchObject({ pieces: 17, amount: 17 * 52000 + 44200, from: '2026-07-01', to: '2026-07-01' });
    expect((await owner.get(`/reports?from=2026-07-01&to=${today}`)).body.purchases).toMatchObject({ amount: report.amount + 17 * 52000 + 44200, other_dates: null });
    await receive({ rows: [row({ name: 'No GST' })] });
    expect(await latest()).not.toHaveProperty('gst');
  });

  test('the same receipt is never added twice', async () => {
    const request = { id: randomUUID(), invoice_no: 'A-1', rows: [row({ name: 'Once' })] };
    const results = await Promise.all([1, 2, 3].map(() => receive(request)));
    expect(new Set(results.map((r) => r.body.results?.[0].saree.stock))).toEqual(new Set([17]));
    const again = await receive({ ...request, id: randomUUID(), supplier: 'reena tex', invoice_no: 'a-1' });
    expect(again.body).toMatchObject({ code: 'RECEIPT_EXISTS', fields: [{ field: 'invoice_no' }] });
    expect((await receive({ ...request, id: randomUUID(), supplier: 'Other' })).status).toBe(201);
  });

  test('one wrong row saves nothing', async () => {
    await owner.put('/settings').send({ ...shop, margin_rules: [{ from: 0, to: 100000, type: 'percent', value: 4000 }] });
    const before = await server.db.collection('sarees').countDocuments();
    const refused = await receive({ rows: [row({ name: 'Good' }), row({ name: 'No margin', price: 900000 })] });
    expect(refused.body.fields[0].field).toBe('rows.1.price');
    expect((await receive({ rows: [row({ fabric: '' })] })).body.fields[0]).toEqual({ field: 'rows.0.fabric', message: 'Enter the fabric, for the barcode' });
    expect(await server.db.collection('sarees').countDocuments()).toBe(before);
    await owner.put('/settings').send(shop);
  });

  test('a bill takes its GST rate from settings, and another rate can be chosen', async () => {
    const { body: saree } = await owner.post('/sarees').send({ ...silk, sku: '' });
    expect(saree.gst_bp).toBeUndefined();
    const lineOf = async (gst) => (await owner.post('/invoices').send(sale(saree.barcode, { items: [{ barcode: saree.barcode, qty: 1, discount: 0, gst_bp: gst }] }))).body;
    expect((await lineOf()).lines[0].gst_bp).toBe(500);
    expect((await lineOf(1800)).lines[0].gst_bp).toBe(1800);
    expect((await lineOf(1200)).message).toMatch(/GST rate/);
    await owner.put('/settings').send({ ...shop, default_gst_bp: 1800 });
    expect((await lineOf()).lines[0].gst_bp).toBe(1800);
    await owner.put('/settings').send({ ...shop, default_gst_bp: 500 });
    expect((await owner.post('/sarees').send({ ...silk, sku: '', gst_bp: 500 })).status).toBe(422);
  });
});

test('the key decides which AI service reads the receipts', async () => {
  expect(chooseReader({ OPENAI_API_KEY: 'a', ANTHROPIC_API_KEY: 'b' })).toEqual({ provider: 'openai', apiKey: 'a', model: 'gpt-6.2-sol' });
  expect(chooseReader({ ANTHROPIC_API_KEY: 'b' })).toEqual({ provider: 'claude', apiKey: 'b', model: 'claude-sonnet-5-6' });
  expect(chooseReader({}).apiKey).toBeUndefined();

  const server = await startServer({ receipt: chooseReader({ ANTHROPIC_API_KEY: 'b' }) });
  await server.addUser('owner@shop.test', 'owner');
  const owner = await server.signIn('owner@shop.test');
  const fake = vi.fn(async () => reply({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(answer) }] }));
  vi.stubGlobal('fetch', fake);
  const { body } = await owner.post('/purchases/receipt').attach('receipt', Buffer.from('%PDF-1.7'), 'a.pdf');
  vi.unstubAllGlobals();
  expect(body.rows).toHaveLength(8);
  expect(fake.mock.calls[0][0]).toBe('https://api.anthropic.com/v1/messages');
  await server.stop();
}, 60000);

test('GST is added on top of the price, and old bills stay as they were', async () => {
  const server = await startServer();
  await server.addUser('owner@shop.test', 'owner');
  const owner = await server.signIn('owner@shop.test');
  const usual = { ...shop, gst_added: undefined };
  await owner.put('/settings').send(shop);
  const { body: saree } = await owner.post('/sarees').send({ ...silk, purchase_price: 101500 });
  const item = { barcode: saree.barcode, qty: 1, discount: 0 };
  const { body: before } = await owner.post('/invoices').send(sale('', { items: [item], expected_total: 101500 }));

  await owner.put('/settings').send({ ...usual, website: 'www.istwa.in', email: 'contact@istwa.in' });
  const { body } = await owner.post('/invoices').send(sale('', { items: [item], round_off: false, expected_total: 106576 }));
  expect(body).toMatchObject({ gst_added: true, totals: { taxable: 101500, cgst: 2538, sgst: 2538, total: 106576 }, shop: { website: 'www.istwa.in', email: 'contact@istwa.in' } });
  expect((await owner.post('/invoices').send(sale('', { items: [item], expected_total: 101500 }))).body.code).toBe('PRICE_CHANGED');

  const { body: corrected } = await owner.post('/invoices').send(sale('', { items: [{ ...item, qty: 2 }], replaces: before._id, expected_total: 203000 }));
  expect(corrected).toMatchObject({ gst_added: false, totals: { total: 203000 } });
  const { body: report } = await owner.get(`/reports?from=${today}&to=${today}`);
  expect(report.sarees[0].amount).toBe(309576);
  expect(report.sales.amount).toBe(309576);
  expect((await owner.put('/settings').send({ ...shop, website: 'javascript:alert(1)' })).status).toBe(422);
  await server.stop();
}, 60000);

test('a photo of a signature becomes ink without paper, and bills keep it', async () => {
  const server = await startServer();
  await server.addUser('owner@shop.test', 'owner');
  await server.addUser('9000000001', 'staff');
  const owner = await server.signIn('owner@shop.test');
  const staff = await server.signIn('9000000001');
  await owner.put('/settings').send(shop);
  expect((await owner.put('/settings').send({ ...shop, website: '', email: '' })).body).toMatchObject({ website: 'www.istwa.in', email: 'Contact@istwa.in' });
  const paper = (ink) => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="800" height="500"><rect width="800" height="500" fill="#d8d6cc"/>${ink}</svg>`)).jpeg().toBuffer();
  const upload = async (who, file) => who.post('/settings/signature').attach('photo', file, 'sign.jpg');
  const signed = await paper('<path d="M200 300 L400 150 L600 300" stroke="#1a3aa8" stroke-width="10" fill="none"/><circle cx="50" cy="50" r="2"/>');
  expect((await upload(staff, signed)).status).toBe(403);
  expect((await upload(owner, await paper(''))).body.message).toMatch(/No signature was found/);
  const { body } = await upload(owner, signed);
  const { body: file } = await owner.get(`/photos/${body.signature_key}`).buffer(true).parse((res, done) => {
    const parts = []; res.on('data', (part) => parts.push(part)); res.on('end', () => done(null, Buffer.concat(parts)));
  });
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  // Cut to the signature: the speck in the corner is gone, and the corners are transparent.
  expect(info.width).toBeGreaterThan(380);
  expect(info.width).toBeLessThan(430);
  expect(data[3]).toBe(0);
  const { body: saree } = await owner.post('/sarees').send(silk);
  expect((await staff.post('/invoices').send(sale(saree.barcode))).body.shop.signature_key).toBe(body.signature_key);

  // A new deployment empties the folder of the server. The signature and the logo are in the database.
  const { body: withLogo } = await owner.post('/settings/logo').attach('photo', signed, 'logo.jpg');
  await rm(server.photoDir, { recursive: true, force: true });
  for (const key of [withLogo.logo_key, withLogo.signature_key]) {
    const { status, headers } = await staff.get(`/photos/${key}`);
    expect([status, headers['content-type']]).toEqual([200, 'image/webp']);
  }
  expect((await owner.get('/photos/unknown.webp')).status).toBe(404);
  expect((await staff.delete('/settings/signature')).status).toBe(403);
  expect((await owner.delete('/settings/signature')).body).toMatchObject({ signature_key: null, logo_key: withLogo.logo_key });
  // A logo that is still a file is copied when the server starts.
  await mkdir(server.photoDir, { recursive: true });
  await writeFile(path.join(server.photoDir, 'old.webp'), 'picture');
  await server.db.collection('settings').updateOne({ _id: 'shop' }, { $set: { logo_key: 'old.webp' } });
  await server.container().keepPictures();
  await rm(server.photoDir, { recursive: true, force: true });
  expect((await owner.get('/photos/old.webp')).status).toBe(200);
  await server.stop();
}, 60000);

test('items can be typed on the bill, without a barcode and without stock', async () => {
  const server = await startServer();
  await server.addUser('owner@shop.test', 'owner');
  const owner = await server.signIn('owner@shop.test');
  await owner.put('/settings').send(shop);
  const { body: saree } = await owner.post('/sarees').send(silk);
  const typed = (extra, item) => ({ manual: { name: 'Handmade', price: 100000, ...extra }, qty: 2, discount: 0, ...item });
  const request = sale('', { items: [{ barcode: saree.barcode, qty: 1, discount: 0 }, typed(), typed({ name: 'Blouse', hsn: '6206', is_saree: false }, { qty: 1 })], expected_total: saree.price + 300000 });
  const { body, status } = await owner.post('/invoices').send(request);
  expect(status).toBe(201);
  expect(body.lines[1]).toMatchObject({ manual: true, is_saree: true, barcode: null, saree_id: null, hsn: null, amount: 200000, stock_counted: false });
  expect(body.lines[2]).toMatchObject({ hsn: '6206', is_saree: false });
  expect((await owner.post('/invoices').send(request)).body._id).toBe(body._id);
  expect((await owner.post('/invoices').send({ ...request, items: [request.items[0], typed({ price: 99900 }), request.items[2]] })).body.code).toBe('REQUEST_ALREADY_USED');

  const bill = (items, total, extra) => owner.post('/invoices').send(sale('', { items, expected_total: total, ...extra }));
  expect((await bill([typed({}, { barcode: saree.barcode })], 200000)).status).toBe(422);
  expect((await bill([{ qty: 1, discount: 0 }], 0)).status).toBe(422);
  expect((await bill([typed({ price: 0 })], 0)).status).toBe(422);
  expect((await bill([typed({}, { discount: 100000 })], 100000)).body.code).toBe('DISCOUNT_NOT_ALLOWED');

  // Correcting it gives the pieces of the saree back, and the typed price can be changed.
  const { body: corrected } = await bill([typed({ price: 90000 })], 180000, { replaces: body._id });
  expect(corrected.lines).toHaveLength(1);
  expect((await owner.get(`/sarees/${saree._id}`)).body.stock).toBe(saree.stock);
  const { body: report } = await owner.get(`/reports?from=${today}&to=${today}`);
  expect(report.sarees).toMatchObject([{ name: 'Handmade', pieces: 2 }]);
  await owner.post(`/invoices/${corrected._id}/cancel`).send({ reason: 'Test is over' });
  expect((await owner.get(`/invoices/${corrected._id}`)).body.status).toBe('cancelled');
  await server.stop();
}, 60000);

test('a saree of the list cannot be typed by hand to sell more than the stock', async () => {
  const server = await startServer();
  await server.addUser('owner@shop.test', 'owner');
  const owner = await server.signIn('owner@shop.test');
  await owner.put('/settings').send(shop);
  const { body: saree } = await owner.post('/sarees').send({ ...silk, purchase_price: 100000, stock: 1 });
  const typed = (name) => owner.post('/invoices').send(sale(saree.barcode, { expected_total: 100000, items: [{ manual: { name, price: 100000 }, qty: 1, discount: 0 }] }));
  expect((await typed(saree.name.toUpperCase())).body.code).toBe('USE_BARCODE');
  expect((await typed('Blouse piece')).status).toBe(201);
  const two = { items: [{ barcode: saree.barcode, qty: 2, discount: 0 }], expected_total: 200000 };
  expect((await owner.post('/invoices').send(sale(saree.barcode, two))).body.code).toBe('NOT_ENOUGH_STOCK');
  await server.stop();
}, 60000);

test('every bill has GST, and earlier bills without it stay as they were', async () => {
  const server = await startServer();
  await server.addUser('owner@shop.test', 'owner');
  const owner = await server.signIn('owner@shop.test');
  await owner.put('/settings').send({ ...shop, gst_added: true });
  const { body: saree } = await owner.post('/sarees').send({ ...silk, purchase_price: 100000 });
  const bill = (total, extra) => owner.post('/invoices').send(sale(saree.barcode, { expected_total: total, ...extra }));
  const { body: first } = await bill(105000);
  expect(first).toMatchObject({ invoice_no: expect.stringMatching(/^IST\/.*\/001$/), totals: { cgst: 2500, sgst: 2500 } });
  expect(first).not.toHaveProperty('with_gst');
  expect((await bill(100000, { with_gst: false })).status).toBe(422);
  // A page that is still open from before the update.
  expect((await bill(105000, { with_gst: true })).body.invoice_no).toMatch(/^IST\/.*\/002$/);

  // A sale without GST from before, paid now, and then corrected.
  const { body: pending } = await bill(105000, { payments: [] });
  const noTax = { gst_bp: 0, cgst: 0, sgst: 0, igst: 0, taxable: 100000, amount: 100000 };
  await server.db.collection('invoices').updateOne({ sale_no: pending.sale_no }, { $set: { with_gst: false,
    lines: [{ ...pending.lines[0], saree_id: new ObjectId(pending.lines[0].saree_id), ...noTax }], totals: { ...pending.totals, taxable: 100000, cgst: 0, sgst: 0, total: 100000 } } });
  const { body: old } = await owner.post(`/invoices/${pending._id}/payments`).send({ id: randomUUID(), method: 'cash', amount: 100000 });
  expect([old.invoice_no, documentTitle(old)]).toEqual([expect.stringMatching(/^ISTN\/.*\/001$/), 'Invoice']);
  expect((await owner.get(`/invoices/${old._id}/pdf`)).status).toBe(200);
  expect((await bill(100000, { replaces: old._id, items: [{ barcode: saree.barcode, qty: 1, discount: 0, gst_bp: 0 }] })).status).toBe(422);
  const { body: corrected } = await bill(105000, { replaces: old._id });
  expect([corrected.invoice_no, documentTitle(corrected)]).toEqual([expect.stringMatching(/^IST\/.*\/003$/), 'Tax Invoice']);
  await server.stop();
}, 60000);

test('without a key, scanning says how to set it up', async () => {
  const server = await startServer();
  await server.addUser('owner@shop.test', 'owner');
  const owner = await server.signIn('owner@shop.test');
  expect((await owner.post('/purchases/receipt').attach('receipt', Buffer.from('%PDF-'), 'a.pdf')).body.code).toBe('RECEIPT_NOT_SET_UP');
  await server.stop();
}, 60000);

test('invoice numbers never get longer than GST allows', () => {
  expect(invoiceNumber('IST', '26-27', 1)).toBe('IST/2026-27/001');
  expect(invoiceNumber('IST', '26-27', 9999)).toBe('IST/2026-27/9999');
  expect(invoiceNumber('IST', '26-27', 10000)).toBe('IST/26-27/10000');
  expect(invoiceNumber('ISTW', '26-27', 1000)).toBe('ISTW/26-27/1000');
});

test('the GST rate of a bill', () => {
  const rates = { gst_rates: [500, 1800], default_gst_bp: 500 };
  expect(gstRateFor({}, rates)).toBe(500);
  expect(gstRateFor({ gst_bp: 1800 }, rates)).toBe(1800);
  expect(gstRateFor({ gst_bp: 1200 }, rates)).toBe(500);
  expect(gstRateFor({ gst_bp: 1200, fixed: true }, rates)).toBe(1200);
  expect(gstRateFor({}, { gst_rates: [1800], default_gst_bp: 500 })).toBe(1800);
  expect(settingsSchema.safeParse({ ...shop, default_gst_bp: 1200 }).error.issues[0].path).toEqual(['default_gst_bp']);
});
