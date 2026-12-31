import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { sale, shop, silk, silkEdit, startServer } from './helpers.js';

describe.each([['replica set', false], ['normal MongoDB on one computer', true]])('stock: %s', (_name, single) => {
  let server;
  let owner;

  beforeAll(async () => {
    server = await startServer({ single });
    await server.addUser('owner@shop.test', 'owner');
    owner = await server.signIn('owner@shop.test');
    await owner.put('/settings').send(shop);
  }, 60000);
  afterAll(() => server?.stop());

  const add = async (extra) => (await owner.post('/sarees').send({ ...silk, sku: '', ...extra })).body;
  const stockOf = async (saree) => (await owner.get(`/sarees/${saree._id}`)).body.stock;
  const bill = (barcode, qty, extra = {}) => owner.post('/invoices')
    .send(sale(barcode, { items: [{ barcode, qty, discount: 0 }], expected_total: 250000 * qty, ...extra }));

  test('each fabric has its own numbers', async () => {
    const fabrics = ['Silk', 'Cotton', 'Soft silk', 'Cotton'];
    const codes = [];
    for (const fabric of fabrics) codes.push((await add({ fabric })).barcode);
    expect(codes).toEqual(['IST-SIL-001', 'IST-COT-001', 'IST-SIL-002', 'IST-COT-002']);
  });

  test('fabric and stock are needed, and editing cannot change the stock', async () => {
    const { body } = await owner.post('/sarees').send({ ...silk, fabric: '', stock: undefined });
    expect(body.fields.map((f) => f.field).sort()).toEqual(['fabric', 'stock']);
    const saree = await add({ stock: 3 });
    expect((await owner.put(`/sarees/${saree._id}`).send({ ...silkEdit(), sku: '', stock: 9 })).status).toBe(422);
    const edited = (await owner.put(`/sarees/${saree._id}`).send(silkEdit({ sku: '', fabric: 'Cotton' }))).body;
    expect(edited).toMatchObject({ stock: 3, barcode: saree.barcode });
  });

  test('a bill takes stock, cancelling gives it back once', async () => {
    const saree = await add({ stock: 5 });
    const { body: invoice } = await bill(saree.barcode, 2);
    expect(await stockOf(saree)).toBe(3);
    const refused = await bill(saree.barcode, 4);
    expect(refused.status).toBe(409);
    expect(refused.body.message).toMatch(/^Only 3 of Kanchipuram Silk in stock/);
    expect(await stockOf(saree)).toBe(3);
    const cancel = () => owner.post(`/invoices/${invoice._id}/cancel`).send({ reason: 'Wrong saree' });
    await Promise.all([cancel(), cancel()]);
    expect(await stockOf(saree)).toBe(5);
  });

  test('many counters at once cannot sell more than the stock', async () => {
    const saree = await add({ stock: 5 });
    const results = await Promise.all(Array.from({ length: 12 }, () => bill(saree.barcode, 1)));
    expect(results.filter((r) => r.status === 201)).toHaveLength(5);
    expect(results.filter((r) => r.body.code === 'NOT_ENOUGH_STOCK')).toHaveLength(7);
    expect(await stockOf(saree)).toBe(0);
    const numbers = (await owner.get('/invoices?limit=5')).body.rows.map((row) => Number(row.invoice_no.split('/').at(-1))).sort((a, b) => a - b);
    expect(numbers.at(-1) - numbers[0]).toBe(4);
  });

  test('a corrected bill can use the pieces of the old bill', async () => {
    const saree = await add({ stock: 3 });
    const { body: old } = await bill(saree.barcode, 3);
    expect(await stockOf(saree)).toBe(0);
    expect((await bill(saree.barcode, 4, { replaces: old._id })).body.message).toMatch(/^Only 3 of/);
    expect((await bill(saree.barcode, 2, { replaces: old._id })).status).toBe(201);
    expect(await stockOf(saree)).toBe(1);
  });

  test('a refused bill changes no stock at all', async () => {
    const [plenty, few] = [await add({ stock: 9 }), await add({ stock: 1 })];
    const items = [{ barcode: plenty.barcode, qty: 2, discount: 0 }, { barcode: few.barcode, qty: 2, discount: 0 }];
    expect((await owner.post('/invoices').send(sale('', { items, expected_total: 1000000 }))).body.code).toBe('NOT_ENOUGH_STOCK');
    expect(await stockOf(plenty)).toBe(9);
  });

  test('pieces can be added and corrected, but not below zero', async () => {
    const saree = await add({ stock: 2 });
    const change = (amount) => owner.post(`/sarees/${saree._id}/stock`).send({ change: amount });
    expect((await change(10)).body.stock).toBe(12);
    expect((await change(-4)).body.stock).toBe(8);
    expect((await change(-9)).body.code).toBe('STOCK_CHANGED');
    expect((await change(1.5)).status).toBe(422);
    expect((await change({ $gt: 0 })).status).toBe(422);
    expect(await stockOf(saree)).toBe(8);
  });

  test('codes saved with slashes change to dashes and keep their number, also in corrected bills', async () => {
    const saree = await add({ stock: 5, fabric: 'Crepe' });
    const { body: old } = await bill(saree.barcode, 1);
    const { ObjectId } = await import('mongodb');
    const slashes = { $set: { barcode: 'IST/CRE/001' } };
    await server.db.command({ collMod: 'sarees', validationLevel: 'off' });
    await server.db.collection('sarees').updateOne({ _id: new ObjectId(saree._id) }, slashes);
    await server.db.command({ collMod: 'sarees', validationLevel: 'strict' });
    await server.db.collection('invoices').updateOne({ _id: new ObjectId(old._id) }, { $set: { 'lines.0.barcode': 'IST/CRE/001' } });
    await server.container().renewOldBarcodes();
    expect((await owner.get(`/sarees/barcode/${encodeURIComponent('IST/CRE/001')}`)).body).toMatchObject({ _id: saree._id, barcode: 'IST-CRE-001' });
    expect((await owner.get('/sarees?search=ist/cre')).body.total).toBe(1);
    await owner.put(`/sarees/${saree._id}`).send(silkEdit({ sku: '', purchase_price: 300000 }));
    expect((await bill('IST/CRE/001', 2, { replaces: old._id })).body.totals.total).toBe(500000);
    expect(await stockOf(saree)).toBe(3);
  });

  test('sarees from before this version keep working', async () => {
    const base = { name: 'Old saree', price: 250000, hsn: '5007', gst_bp: 500, active: true, sku: null, mrp: null,
      colour: null, photo_key: null, created_at: new Date() };
    await server.db.collection('sarees').insertMany([{ ...base, barcode: '1000000001', fabric: 'cotton' },
      { ...base, barcode: '1000000002', fabric: null }]);
    const { body: invoice } = await bill('1000000001', 1);
    await server.container().renewOldBarcodes();
    await server.container().renewOldBarcodes();
    const found = async (code) => (await owner.get(`/sarees/barcode/${encodeURIComponent(code)}`)).body;
    const renewed = await found('1000000001');
    expect(renewed.barcode).toBe('IST-COT-003');
    expect((await found('ist-cot-003'))._id).toBe(renewed._id);

    // No stock number yet: it can be sold, and cancelling an older bill adds nothing.
    expect((await bill(renewed.barcode, 1)).status).toBe(201);
    await owner.post(`/sarees/${renewed._id}/stock`).send({ change: 4 });
    await owner.post(`/invoices/${invoice._id}/cancel`).send({ reason: 'Wrong saree' });
    expect(await stockOf(renewed)).toBe(4);

    const plain = await found('1000000002');
    expect(plain.barcode).toBe('1000000002');
    const filled = (await owner.put(`/sarees/${plain._id}`).send(silkEdit({ sku: '', fabric: 'Linen' }))).body;
    expect(filled.barcode).toBe('IST-LIN-001');
  });
});
