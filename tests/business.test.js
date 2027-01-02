import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { indianToday, sellingPriceFor, settingsSchema, taxRows } from '#shared';
import { prepareDatabase } from '../src/config/database.js';
import { sale, shop, silk, silkEdit, startServer } from './helpers.js';

const today = indianToday();

describe.each([['replica set', false], ['normal MongoDB on one computer', true]])('%s', (_name, single) => {
  let server;
  let owner;
  let staff;
  let saree;

  beforeAll(async () => {
    server = await startServer({ single });
    await server.addUser('owner@shop.test', 'owner');
    await server.addUser('9000000001', 'staff');
    owner = await server.signIn('owner@shop.test');
    staff = await server.signIn('9000000001');
    await owner.put('/settings').send(shop);
    saree = (await staff.post('/sarees').send({ ...silk, stock: 50 })).body;
  }, 60000);
  afterAll(() => server?.stop());

  const stock = async () => (await staff.get(`/sarees/${saree._id}`)).body.stock;
  const pay = (id, extra) => staff.post(`/invoices/${id}/payments`).send({ id: randomUUID(), method: 'upi', amount: 100000, ...extra });
  const report = async () => (await owner.get(`/reports?from=${today}&to=${today}`)).body;

  test('a pending sale is sold, but gets its invoice number only with the last payment', async () => {
    const before = await stock();
    const { body } = await staff.post('/invoices').send(sale(saree.barcode, { payments: [{ method: 'cash', amount: 50000, received_by: 'Ravi', date: today }] }));
    expect(body).toMatchObject({ status: 'pending', sale_no: 'SALE-00001' });
    expect(body.invoice_no).toBeUndefined();
    expect(await stock()).toBe(before - 1);
    expect((await pay(body._id, { amount: 200001 })).body.fields[0]).toEqual({ field: 'amount', message: 'Only ₹2,000.00 is still to be paid' });
    expect((await pay(body._id)).body.status).toBe('pending');
    const last = { id: randomUUID() };
    const results = await Promise.all([1, 2, 3].map(() => pay(body._id, last)));
    expect(new Set(results.map((r) => r.body.invoice_no)).size).toBe(1);
    expect(results[0].body).toMatchObject({ status: 'active', invoice_no: expect.stringMatching(/^IST\/20\d\d-\d\d\/001$/) });
    expect(results[0].body.payments).toHaveLength(3);
    expect((await pay(body._id)).body.code).toBe('ALREADY_PAID');
  });

  test('two pending sales do not collide, and unpaid sales leave no gap in the numbers', async () => {
    const pending = [];
    for (let i = 0; i < 3; i += 1) pending.push((await staff.post('/invoices').send(sale(saree.barcode, { payments: [] }))).body);
    expect(new Set(pending.map((p) => p.sale_no)).size).toBe(3);
    const { body: paid } = await staff.post('/invoices').send(sale(saree.barcode));
    expect(paid.invoice_no).toMatch(/\/002$/);
    expect((await staff.get('/invoices?status=pending')).body.total).toBe(3);
    const before = await stock();
    expect((await owner.post(`/invoices/${pending[0]._id}/cancel`).send({ reason: 'Not taken' })).body.status).toBe('cancelled');
    expect(await stock()).toBe(before + 1);
    expect((await pay(pending[0]._id)).body.code).toBe('ALREADY_CANCELLED');
  });

  test('payments are checked', async () => {
    const send = async (payments) => (await staff.post('/invoices').send(sale(saree.barcode, { payments }))).body.fields?.map((f) => f.message);
    expect(await send([{ method: 'cash', amount: 250001 }])).toEqual(['The payments are more than the total']);
    expect(await send([{ method: 'upi', amount: 1, received_by: 'Ravi' }])).toEqual(['Received by is only for cash']);
    expect(await send([{ method: 'cash', amount: 1, date: '2999-01-01' }])).toEqual(['The date cannot be in the future']);
    expect(await send([{ method: 'gold', amount: 1 }])).toEqual(['Choose a payment method']);
  });

  test('round off can be switched off for a bill', async () => {
    const items = [{ barcode: saree.barcode, qty: 1, discount: 1050 }];
    const send = (extra) => staff.post('/invoices').send(sale(saree.barcode, { items, ...extra }));
    expect((await send({ expected_total: 249000 })).body.totals).toMatchObject({ total: 249000, round_off: 50 });
    expect((await send({ expected_total: 248950, round_off: false })).body.totals).toMatchObject({ total: 248950, round_off: 0 });
  });

  test('purchases add stock once and set the purchase price; only the owner removes them', async () => {
    const before = await stock();
    const row = { date: today, code: saree.barcode.replaceAll('/', '-').toLowerCase(), qty: 8, price: 61700, supplier: 'SS', invoice_no: 'SS/1858' };
    const rows = [row, { ...row, code: 'KS-1', qty: 2 }, { ...row, code: 'NOPE' }];
    const send = async () => (await staff.post('/purchases/import').send({ rows })).body.results.map((r) => r.status);
    expect(await send()).toEqual(['added', 'added', 'problem']);
    expect(await send()).toEqual(['existing', 'existing', 'problem']);
    expect(await stock()).toBe(before + 10);
    expect((await staff.get(`/sarees/${saree._id}`)).body).toMatchObject({ purchase_price: 61700, price: 61700 });
    expect((await staff.post('/purchases').send({ ...row, code: 'NOPE' })).body.fields[0].field).toBe('code');
    const again = (await staff.post('/purchases').send({ ...row, qty: 1, price: 250000 })).body;
    expect(again).toMatchObject({ old_selling_price: 61700, new_selling_price: 250000 });
    expect((await staff.post('/purchases').send({ ...row, qty: 1, price: 250000 })).body.new_selling_price).toBeUndefined();
    await server.db.collection('purchases').deleteMany({ qty: 1 });
    await staff.post(`/sarees/${saree._id}/stock`).send({ change: -2 });
    const { rows: [purchase] } = (await staff.get('/purchases?search=SS/18')).body;
    expect((await staff.delete(`/purchases/${purchase._id}`)).status).toBe(403);
    expect((await owner.delete(`/purchases/${purchase._id}`)).status).toBe(204);
    expect(await stock()).toBe(before + 10 - purchase.qty);
  });

  test('the report adds up and is for the owner', async () => {
    expect((await staff.get(`/reports?from=${today}&to=${today}`)).status).toBe(403);
    expect((await owner.get('/reports?from=2026-02-01&to=2026-01-01')).status).toBe(422);
    const body = await report();
    const live = (await owner.get('/invoices?limit=100')).body.rows.filter((i) => i.status !== 'cancelled');
    const total = live.reduce((sum, i) => sum + i.totals.total, 0);
    const paid = live.flatMap((i) => i.payments).reduce((sum, p) => sum + p.amount, 0);
    expect(body.sales).toMatchObject({ amount: total, bills: live.length });
    expect(body.collected.amount).toBe(paid);
    expect(body.pending.balance).toBe(total - paid);
    expect(body.days[0]).toMatchObject({ date: today, sales: total, collected: paid });
    expect(body.days[0].cash + body.days[0].upi + body.days[0].other).toBe(paid);
    expect(body.sales.previous).toBe(0);
    const tomorrow = new Date(Date.parse(today) + 864e5).toISOString().slice(0, 10);
    expect((await owner.get(`/reports?from=${tomorrow}&to=${tomorrow}`)).body.sales).toMatchObject({ amount: 0, previous: total });
    expect(body.fabrics[0]._id).toBe('PURE SILK');
    expect(body.stock.pieces).toBe(await stock());
  });

  test('bills from before payments were recorded still work in the report', async () => {
    const old = await server.db.collection('invoices').findOne({ status: 'active' }, { projection: { _id: 0, payments: 0 } });
    const before = await report();
    await server.db.collection('invoices').insertOne({ ...old, invoice_no: 'IST/25-26/00001', request_id: randomUUID() });
    const after = await report();
    expect(after.collected.amount - before.collected.amount).toBe(old.totals.total);
    expect(after.collected.methods.unrecorded).toBe(old.totals.total);
    expect(after.pending).toEqual(before.pending);
  });

  test('HSN is optional, also in bills', async () => {
    const { body } = await staff.post('/sarees').send({ ...silk, sku: '', hsn: '', stock: 5 });
    expect(body.hsn).toBeNull();
    expect((await staff.post('/invoices').send(sale(body.barcode))).status).toBe(201);
    expect((await staff.post('/sarees').send({ ...silk, sku: '', hsn: '50' })).body.fields[0].message).toBe('HSN must be 4, 6 or 8 digits');
  });

  test('low stock list follows the limit in settings', async () => {
    const low = async () => (await staff.get('/sarees?stock=low&status=active')).body.total;
    await owner.put('/settings').send({ ...shop, low_stock_limit: 2 });
    await staff.post('/sarees').send({ ...silk, sku: '', name: 'Few', stock: 2 });
    expect(await low()).toBe(1);
    await owner.put('/settings').send({ ...shop, low_stock_limit: 1 });
    expect(await low()).toBe(0);
    await owner.put('/settings').send({ ...shop, low_stock_limit: '' });
    expect((await owner.get('/settings')).body.low_stock_limit).toBeNull();
    expect(await low()).toBe(0);
  });

  test('notebooks are encrypted and open only with their code', async () => {
    const { body: book } = await staff.post('/notebooks').send({ name: 'Asha diary', code: 'lotus-77' });
    expect((await staff.post('/notebooks').send({ name: 'X', code: '123' })).status).toBe(422);
    const url = `/notebooks/${book._id}`;
    const note = { code: 'lotus-77', date: today, text: 'Paid weaver ₹5,000 secretly' };
    const { body: first } = await staff.post(`${url}/notes`).send(note);
    await staff.post(`${url}/notes`).send({ ...note, date: '2026-01-01', text: 'Older' });
    expect((await staff.post(`${url}/open`).send({ code: 'lotus-77' })).body.notes.map((n) => n.text)).toEqual([note.text, 'Older']);

    const saved = JSON.stringify([await server.db.collection('note_entries').find().toArray(), await server.db.collection('notebooks').find().toArray()]);
    expect(saved).not.toMatch(/weaver|lotus/);
    expect(JSON.stringify((await owner.get('/notebooks')).body)).not.toMatch(/salt|locked/);

    expect((await owner.post(`${url}/open`).send({ code: 'wrong-code' })).body.code).toBe('WRONG_CODE');
    expect((await owner.post(`${url}/notes`).send({ ...note, code: 'wrong-code' })).body.code).toBe('WRONG_CODE');
    await staff.put(`${url}/notes/${first._id}`).send({ ...note, text: 'Changed' });
    expect((await staff.post(`${url}/open`).send({ code: 'lotus-77' })).body.notes[0].text).toBe('Changed');
    await staff.post(`${url}/notes/${first._id}/delete`).send({ code: 'lotus-77' });
    expect((await staff.post(`${url}/open`).send({ code: 'lotus-77' })).body.notes).toHaveLength(1);

    for (let i = 0; i < 8; i += 1) await staff.post(`${url}/open`).send({ code: `guess-${i}` });
    expect((await staff.post(`${url}/open`).send({ code: 'lotus-77' })).status).toBe(429);
    expect((await staff.post(`${url}/delete`).send({})).status).toBe(429);
    expect((await owner.post(`${url}/delete`).send({})).status).toBe(204);
    expect(await server.db.collection('note_entries').countDocuments()).toBe(0);
  });

  test('staff cannot delete a notebook without its code', async () => {
    const { body: book } = await owner.post('/notebooks').send({ name: 'Owner', code: 'secret-1' });
    expect((await staff.post(`/notebooks/${book._id}/delete`).send({})).body.code).toBe('WRONG_CODE');
  });

  test('a corrected sale keeps its payments and can become paid', async () => {
    const { body: old } = await staff.post('/invoices').send(sale(saree.barcode, { payments: [{ method: 'upi', amount: 1000 }] }));
    const { body } = await owner.post('/invoices').send(sale(saree.barcode, { replaces: old._id }));
    expect(body).toMatchObject({ status: 'active', replaces_no: old.sale_no });
    expect((await owner.get(`/invoices/${old._id}`)).body.cancel_reason).toBe(`Replaced by ${body.invoice_no}`);
  });

  test('purchase price is optional and is kept private from bills', async () => {
    await staff.put(`/sarees/${saree._id}`).send(silkEdit());
    const { body } = await staff.post('/invoices').send(sale(saree.barcode));
    expect(JSON.stringify(body)).not.toMatch(/purchase_price/);
  });
});

test('a database from the earlier version is upgraded', async () => {
  const server = await startServer();
  const invoices = server.db.collection('invoices');
  await invoices.dropIndex('invoice_no_once');
  await invoices.createIndex({ invoice_no: 1 }, { name: 'invoice_no_unique', unique: true });
  await prepareDatabase(server.db);
  await prepareDatabase(server.db);
  const names = (await invoices.indexes()).map((index) => index.name);
  expect(names).toContain('invoice_no_once');
  expect(names).not.toContain('invoice_no_unique');
  await server.stop();
}, 60000);

test('emptied fields are cleared', async () => {
  const server = await startServer();
  await server.addUser('owner@shop.test', 'owner');
  const owner = await server.signIn('owner@shop.test');
  await owner.put('/settings').send({ ...shop, phone: '9000000009' });
  expect((await owner.put('/settings').send({ ...shop, phone: '' })).body.phone).toBeNull();
  const { body } = await owner.post('/sarees').send({ ...silk, mrp: 300000, colour: 'Red', region: 'Gadwal' });
  expect(body.region).toBe('Gadwal');
  expect((await owner.get('/sarees?search=gadwal')).body.total).toBe(1);
  expect((await owner.put(`/sarees/${body._id}`).send(silkEdit({ sku: '', colour: '' }))).body).toMatchObject({ mrp: null, colour: null, sku: null });
  expect((await owner.put(`/sarees/${body._id}`).send(silkEdit({ region: ' ' }))).body.fields).toEqual([{ field: 'region', message: 'Region is required' }]);
  await server.stop();
}, 60000);

test('the selling price comes only from the purchase price and the margin', async () => {
  const server = await startServer();
  await server.addUser('owner@shop.test', 'owner');
  const owner = await server.signIn('owner@shop.test');
  const margins = (value) => owner.put('/settings').send({ ...shop, margin_rules: [{ from: 0, to: 300000, type: 'percent', value }] });
  await margins(4000);
  const send = (extra) => owner.post('/sarees').send({ ...silk, sku: '', ...extra });
  expect((await send({ price: 1 })).status).toBe(422);
  expect((await send({ purchase_price: '' })).body.fields[0].field).toBe('purchase_price');
  expect((await send({ purchase_price: 400000 })).body.message).toBe('No margin is set for ₹4,000.00. Add it in Settings first');
  expect((await send({ mrp: 300000 })).body.fields[0]).toEqual({ field: 'mrp', message: 'MRP is below the selling price of ₹3,500.00' });
  const { body } = await send();
  expect(body.price).toBe(350000);

  await margins(5000);
  const edit = async (extra) => (await owner.put(`/sarees/${body._id}`).send(silkEdit({ sku: '', ...extra }))).body;
  expect((await edit({ colour: 'Red' })).price).toBe(350000);
  expect((await edit({ purchase_price: 200000 })).price).toBe(300000);
  expect((await edit({ purchase_price: undefined })).fields[0].field).toBe('purchase_price');

  await server.db.collection('sarees').insertOne({ barcode: '1000000009', name: 'Old', price: 99900, hsn: '5007', gst_bp: 500, active: true, created_at: new Date() });
  const old = (await owner.get('/sarees/barcode/1000000009')).body;
  const changed = await owner.put(`/sarees/${old._id}`).send(silkEdit({ sku: '', purchase_price: undefined }));
  expect(changed.body.price).toBe(99900);
  await server.stop();
}, 60000);

test('margins by price range', () => {
  const rules = [{ from: 0, to: 100000, type: 'percent', value: 4000 }, { from: 100001, type: 'amount', value: 50000 }];
  expect(sellingPriceFor(61700, rules)).toBe(86400);
  expect(sellingPriceFor(100000, rules)).toBe(140000);
  expect(sellingPriceFor(100050, [rules[0]])).toBe(140100);
  expect(sellingPriceFor(100001, rules)).toBe(150100);
  expect([sellingPriceFor(undefined, rules), sellingPriceFor(5, [])]).toEqual([null, null]);
  const check = (margins) => settingsSchema.safeParse({ ...shop, margin_rules: margins }).error?.issues.map((i) => i.message);
  expect(check(rules)).toBeUndefined();
  expect(check([rules[0], { from: 100000, type: 'amount', value: 1 }])).toEqual(['This range overlaps another one']);
  expect(check([{ from: 500, to: 100, type: 'amount', value: 1 }])).toEqual(['Must be above "From"']);
});

test('tax rows show half the GST rate each', () => {
  const line = { gst_bp: 500, cgst: 10, sgst: 10, igst: 20 };
  expect(taxRows([line, line, { ...line, gst_bp: 1800 }], false).map((r) => [r.label, r.amount]))
    .toEqual([['CGST @ 2.5%', 20], ['SGST @ 2.5%', 20], ['CGST @ 9%', 10], ['SGST @ 9%', 10]]);
  expect(taxRows([line], true)).toEqual([{ label: 'IGST @ 5%', amount: 20 }]);
});
