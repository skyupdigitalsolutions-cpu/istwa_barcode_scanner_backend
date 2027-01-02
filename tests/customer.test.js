import { randomUUID } from 'node:crypto';
import supertest from 'supertest';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { indianToday } from '#shared';
import { sale, shop, silk, startServer } from './helpers.js';

const today = indianToday();
const later = '2099-01-15';
const PHONE = '9876543210';

describe.each([['replica set', false], ['normal MongoDB on one computer', true]])('customers: %s', (_name, single) => {
  let server;
  let owner;
  let staff;
  let barcode;

  beforeAll(async () => {
    server = await startServer({ single });
    await server.addUser('owner@shop.test', 'owner');
    await server.addUser('9000000001', 'staff');
    owner = await server.signIn('owner@shop.test');
    staff = await server.signIn('9000000001');
    await owner.put('/settings').send(shop);
    barcode = (await owner.post('/sarees').send(silk)).body.barcode;
  }, 60000);
  afterAll(() => server?.stop());

  const bill = (extra) => staff.post('/invoices').send(sale(barcode, extra));
  const list = async (query = '') => (await staff.get(`/customers${query}`)).body;
  const followUps = async (query = '') => (await staff.get(`/follow-ups${query}`)).body;

  test('a bill saves its customer, and empty fields do not remove details', async () => {
    await bill({ customer: { name: 'Asha', phone: PHONE, address: 'MG Road', state_code: '27' } });
    await bill({ customer: { name: 'Asha Rao', phone: PHONE }, payments: [{ method: 'cash', amount: 50000 }] });
    // Every bill needs both.
    const missing = async (customer) => (await bill({ customer })).body.fields.map(({ field }) => field);
    expect(await missing({})).toEqual(['customer.name', 'customer.phone']);
    expect(await missing({ name: 'No number', phone: '' })).toEqual(['customer.phone']);
    expect(await missing({ name: ' ', phone: PHONE })).toEqual(['customer.name']);
    const { rows, total } = await list();
    expect(total).toBe(1);
    expect(rows[0]).toMatchObject({ name: 'Asha Rao', phone: PHONE, address: 'MG Road', bills: 2, total: 500000, pending: 200000 });
    const { body } = await staff.get(`/customers/${rows[0]._id}`);
    expect(body.latest_bills).toHaveLength(2);
    expect(body.latest_bills[0]).not.toHaveProperty('lines');
  });

  test('ten first bills at once make one customer', async () => {
    const results = await Promise.all(Array.from({ length: 10 }, () => bill({ customer: { name: 'Ten', phone: '9876500000' } })));
    expect(results.every((r) => r.status === 201 && r.body.customer_saved === undefined)).toBe(true);
    expect((await list('?search=98765000')).rows).toMatchObject([{ bills: 10 }]);
  });

  test('customers can be added, changed and searched; one number belongs to one customer', async () => {
    const { body: made, status } = await staff.post('/customers').send({ name: 'Meena', phone: '9123456780', gstin: '', address: '', state_code: '' });
    expect(status).toBe(201);
    expect((await staff.post('/customers').send({ name: 'Copy', phone: '9123456780' })).body.fields[0].field).toBe('phone');
    expect((await staff.post('/customers').send({ name: 'X' })).body.fields[0]).toEqual({ field: 'phone', message: 'Enter a 10-digit mobile number' });
    expect((await staff.post('/customers').send({ name: 'X', phone: '9123456781', gstin: '27AAPFU0939F1ZV', state_code: '29' })).body.fields[0].field).toBe('state_code');
    await bill({ customer: { name: 'Meena', phone: '9123456780' } });
    // The number changes: her earlier bill is still hers.
    await staff.put(`/customers/${made._id}`).send({ name: 'Meena K', phone: '9123456799', address: 'Salem' });
    expect((await list('?search=meena')).rows).toMatchObject([{ phone: '9123456799', address: 'Salem', bills: 1 }]);
    expect((await list('?search=.*')).total).toBe(0);
  });

  test('a follow-up is entered with the bill, and saved once', async () => {
    const request = sale(barcode, { customer: { name: 'Ravi', phone: '9000011111' }, follow_up: { date: today, note: 'Blouse piece' } });
    const [first] = await Promise.all([1, 2, 3].map(() => staff.post('/invoices').send(request)));
    const due = await followUps('?show=due');
    expect(due.rows).toMatchObject([{ note: 'Blouse piece', done: false, bill: first.body.invoice_no, customer: { name: 'Ravi', phone: '9000011111' } }]);
    expect((await followUps(`?invoice=${first.body._id}&show=all`)).total).toBe(1);
    const refused = await bill({ customer: { name: 'Ravi' }, follow_up: { date: today } });
    expect(refused.body.fields[0]).toEqual({ field: 'customer.phone', message: 'Enter a 10-digit mobile number' });
    expect((await bill({ customer: { name: 'Ravi', phone: '9000011111' }, follow_up: { date: '2020-01-01' } })).body.fields[0].field).toBe('follow_up.date');
  });

  test('follow-ups can be added later, moved and finished', async () => {
    const { body: saved } = await bill({ customer: { name: 'Lata', phone: '9000022222' } });
    const add = (extra) => staff.post('/follow-ups').send({ id: randomUUID(), date: later, note: 'Call', ...extra });
    const { body: one } = await add({ invoice_id: saved._id });
    const customer = (await list('?search=lata')).rows[0]._id;
    expect((await add({ customer_id: customer })).status).toBe(201);
    expect((await followUps(`?customer=${customer}`)).total).toBe(2);
    expect((await staff.put(`/follow-ups/${one._id}`).send({ date: today, note: '' })).body).toMatchObject({ date: today, note: null });
    expect((await staff.patch(`/follow-ups/${one._id}/done`).send({ done: true })).body).toMatchObject({ done: true, done_by_name: '9000000001' });
    expect((await followUps(`?customer=${customer}`)).total).toBe(1);
    expect((await add({})).status).toBe(422);
    expect((await add({ customer_id: customer, invoice_id: saved._id })).status).toBe(422);
    // A bill from before the mobile number was required.
    const { body: walkIn } = await bill({});
    await server.db.collection('invoices').updateOne({ invoice_no: walkIn.invoice_no }, { $set: { customer: {} } });
    expect((await add({ invoice_id: walkIn._id })).body.code).toBe('PHONE_NEEDED');
    // Only the owner removes a customer. The bills stay.
    expect((await staff.delete(`/customers/${customer}`)).status).toBe(403);
    expect((await owner.delete(`/customers/${customer}`)).status).toBe(204);
    expect((await followUps(`?customer=${customer}&show=all`)).total).toBe(0);
    expect((await owner.get(`/invoices/${saved._id}`)).body.customer.name).toBe('Lata');
  });

  test('customers of earlier bills are brought in once', async () => {
    await server.db.collection('customers').deleteMany({});
    await server.container().addOldCustomers();
    const { total } = await list();
    expect(total).toBeGreaterThan(3);
    expect((await list('?search=asha')).rows).toMatchObject([{ name: 'Asha Rao', bills: 2 }]);
    await server.container().addOldCustomers();
    expect((await list()).total).toBe(total);
  });

  test('sign-in is needed', async () => {
    expect((await supertest(server.app).get('/api/customers')).status).toBe(401);
    expect((await supertest(server.app).get('/api/follow-ups')).status).toBe(401);
  });
});
