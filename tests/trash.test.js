import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { sale, shop, silk, silkEdit, startServer } from './helpers.js';

describe.each([['replica set', false], ['normal MongoDB on one computer', true]])('recycle bin: %s', (_name, single) => {
  let server;
  let owner;
  let staff;
  beforeAll(async () => {
    server = await startServer({ single });
    await server.addUser('owner@shop.test', 'owner');
    await server.addUser('staff@shop.test', 'staff');
    owner = await server.signIn('owner@shop.test');
    staff = await server.signIn('staff@shop.test');
    await owner.put('/settings').send({ ...shop });
  }, 60000);
  afterAll(() => server.stop());

  const add = async (extra) => (await owner.post('/sarees').send({ ...silk, sku: '', ...extra })).body;
  const newest = async () => (await owner.get('/trash')).body.rows[0];
  const restore = (item) => owner.post(`/trash/${item._id}/restore`).send({});

  test('a deleted saree is nowhere to be found, and comes back as it was', async () => {
    const saree = await add({ name: 'Bin Saree', sku: 'BIN-1', stock: 5 });
    const bill = (await owner.post('/invoices').send(sale(saree.barcode))).body;
    expect(bill.invoice_no).toBeTruthy();
    expect((await staff.delete(`/sarees/${saree._id}`)).status).toBe(403);
    expect((await owner.delete(`/sarees/${saree._id}`)).status).toBe(204);
    expect((await owner.delete(`/sarees/${saree._id}`)).status).toBe(404);
    for (const status of ['all', 'hidden', 'active']) expect((await owner.get(`/sarees?status=${status}&search=Bin`)).body.total).toBe(0);
    expect((await owner.get(`/sarees/${saree._id}`)).status).toBe(404);
    expect((await owner.put(`/sarees/${saree._id}`).send(silkEdit({ sku: '' }))).status).toBe(404);
    expect((await owner.patch(`/sarees/${saree._id}/active`).send({ active: true })).status).toBe(404);
    expect((await owner.get(`/sarees/barcode/${saree.barcode}`)).body.code).toBe('SAREE_DELETED');
    expect((await owner.post('/purchases').send({ date: '2026-07-01', code: saree.barcode, qty: 1 })).status).toBe(422);
    // Cancelling its old bill still puts the piece back.
    expect((await owner.post(`/invoices/${bill._id}/cancel`).send({ reason: 'Wrong bill' })).status).toBe(200);

    const other = await add({ name: 'Same code', sku: 'BIN-1' });
    expect(other.sku).toBe('BIN-1');
    expect(other.barcode).not.toBe(saree.barcode);
    const item = await newest();
    expect(item).toMatchObject({ type: 'saree', name: 'Bin Saree', deleted_by_name: expect.any(String) });
    expect((await restore(item)).body.message).toMatch(/design code/);
    expect((await owner.delete(`/trash/${item._id}`)).status).toBe(409);
    await owner.put(`/sarees/${other._id}`).send(silkEdit({ sku: '' }));
    expect((await restore(item)).body).toEqual({ type: 'saree', name: 'Bin Saree' });
    expect((await owner.get(`/sarees/${saree._id}`)).body).toMatchObject({ active: true, sku: 'BIN-1', stock: 5 });
    expect((await restore(item)).status).toBe(404);
  });

  test('a restored purchase adds its pieces again', async () => {
    const saree = await add({ name: 'Bought', stock: 1 });
    const purchase = (await owner.post('/purchases').send({ date: '2026-07-01', code: saree.barcode, qty: 4 })).body;
    const stock = async () => (await owner.get(`/sarees/${saree._id}`)).body.stock;
    await owner.delete(`/purchases/${purchase._id}`);
    expect(await stock()).toBe(1);
    expect((await owner.get('/purchases?search=Bought')).body.total).toBe(0);
    expect((await restore(await newest())).status).toBe(200);
    expect(await stock()).toBe(5);
    expect((await owner.get('/purchases?search=Bought')).body.rows[0]).toEqual(purchase);
  });

  test('a receipt that was scanned again cannot be restored on top', async () => {
    const receive = () => owner.post('/purchases/receive').send({ id: crypto.randomUUID(), date: '2026-07-01', supplier: 'REENA TEX', invoice_no: 'R-7', rows: [{ name: 'Twice', fabric: 'Silk', qty: 3, price: 50000 }] });
    const first = (await receive()).body.results[0].saree;
    const { rows: [purchase] } = (await owner.get('/purchases?search=Twice')).body;
    await owner.delete(`/purchases/${purchase._id}`);
    const item = await newest();
    expect((await receive()).status).toBe(201);
    expect((await restore(item)).body.message).toMatch(/entered again/);
    expect((await owner.get(`/sarees/${first._id}`)).body.stock).toBe(0);
  });

  test('customers come back with their follow-ups, but never twice', async () => {
    const customer = (await owner.post('/customers').send({ name: 'Asha', phone: '9000000001' })).body;
    await owner.post('/follow-ups').send({ id: crypto.randomUUID(), customer_id: customer._id, date: '2027-01-10', note: 'Call' });
    const follow = async () => (await owner.get(`/follow-ups?customer=${customer._id}`)).body.total;
    expect(await follow()).toBe(1);
    await owner.delete(`/customers/${customer._id}`);
    expect(await follow()).toBe(0);
    const item = await newest();
    const again = (await owner.post('/customers').send({ name: 'Asha 2', phone: '9000000001' })).body;
    expect((await restore(item)).status).toBe(409);
    expect((await newest())._id).toBe(item._id);
    await owner.delete(`/customers/${again._id}`);
    expect((await restore(item)).status).toBe(200);
    expect(await follow()).toBe(1);
    expect((await owner.get(`/customers/${customer._id}`)).body.name).toBe('Asha');
    const left = await newest();
    expect(left.name).toBe('Asha 2');
    expect((await owner.delete(`/trash/${left._id}`)).status).toBe(204);
    expect((await owner.delete(`/trash/${left._id}`)).status).toBe(404);
    expect(await server.db.collection('trash_docs').countDocuments({ from: 'customers' })).toBe(0);
  });

  test('notebooks and notes stay locked in the bin', async () => {
    const code = 'lotus-77';
    const book = (await staff.post('/notebooks').send({ name: 'Private', code })).body;
    const url = `/notebooks/${book._id}`;
    const note = (await staff.post(`${url}/notes`).send({ code, date: '2026-07-01', text: 'Secret words' })).body;
    expect((await staff.post(`${url}/notes/${note._id}/delete`).send({ code })).status).toBe(204);
    const noteItem = await newest();
    expect(noteItem).toMatchObject({ type: 'note', detail: 'Private' });
    expect(JSON.stringify(await server.db.collection('trash_docs').find().toArray())).not.toContain('Secret');
    await owner.post(`${url}/delete`).send({});
    const bookItem = await newest();
    expect((await restore(noteItem)).body.message).toMatch(/notebook first/);
    await restore(bookItem);
    await restore(noteItem);
    expect((await staff.post(`${url}/open`).send({ code })).body.notes[0].text).toBe('Secret words');
  });

  test('only the owner can open the bin', async () => {
    expect((await staff.get('/trash')).status).toBe(403);
    expect((await staff.post(`/trash/${'a'.repeat(24)}/restore`).send({})).status).toBe(403);
  });
});
