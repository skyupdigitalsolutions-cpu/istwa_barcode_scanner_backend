import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { withDashes } from '#shared';
import { PASSWORD, sale, shop, silk, silkEdit, startServer } from './helpers.js';

describe.each([['replica set', false], ['normal MongoDB on one computer', true]])('%s', (_name, single) => {
  let server;
  let owner;
  let staff;
  let barcode;
  let sareeId;

  beforeAll(async () => {
    server = await startServer({ single });
    await server.addUser('owner@shop.test', 'owner');
    await server.addUser('9000000001', 'staff');
    owner = await server.signIn('owner@shop.test');
    staff = await server.signIn('9000000001');
  }, 60000);
  afterAll(() => server?.stop());

  test('invoices need shop settings first', async () => {
    const saree = (await staff.post('/sarees').send(silk)).body;
    expect(saree.barcode).toBe('IST-SIL-001');
    ({ barcode, _id: sareeId } = saree);
    expect((await staff.post('/invoices').send(sale(barcode))).body.code).toBe('SETTINGS_REQUIRED');
    expect((await owner.put('/settings').send(shop)).body.configured).toBe(true);
  });

  test('settings check the GSTIN and the state', async () => {
    const bad = await owner.put('/settings').send({ ...shop, state_code: '29' });
    expect(bad.body.fields[0]).toEqual({ field: 'state_code', message: 'State does not match the GSTIN' });
  });

  test('repeated design code is shown on its field', async () => {
    const response = await staff.post('/sarees').send(silk);
    expect(response.status).toBe(409);
    expect(response.body.fields).toEqual([{ field: 'sku', message: 'This design code is already used' }]);
  });

  test('a blank design code can be used many times', async () => {
    for (const name of ['Plain A', 'Plain B']) {
      expect((await staff.post('/sarees').send({ ...silk, name, sku: '' })).status).toBe(201);
    }
  });

  test('import adds rows, skips repeats and reports problems one by one', async () => {
    const rows = [{ ...silk, name: 'Import A', sku: 'IMP-1' }, { ...silk, name: 'Import B', sku: '' },
      { ...silk, name: 'Used code' }, { ...silk, name: 'MRP too low', sku: 'IMP-2', mrp: 100 }];
    const first = (await staff.post('/sarees/import').send({ rows })).body.results;
    expect(first.map((r) => r.status)).toEqual(['added', 'added', 'problem', 'problem']);
    expect(first[2].message).toBe('This design code is already used');
    const again = (await staff.post('/sarees/import').send({ rows })).body.results;
    expect(again.slice(0, 2).map((r) => [r.status, r.saree.barcode]))
      .toEqual(first.slice(0, 2).map((r) => ['existing', r.saree.barcode]));
    expect((await staff.post('/sarees/import').send({ rows: Array(51).fill(rows[0]) })).status).toBe(422);
    expect((await staff.post('/sarees/import').send({ rows: [{ name: { $ne: 1 } }] })).status).toBe(422);
  });

  test('a saree needs no GST rate and no HSN code', async () => {
    const { body, status } = await staff.post('/sarees').send({ ...silk, name: 'No HSN', sku: 'X', hsn: '' });
    expect(status).toBe(201);
    expect(body).toMatchObject({ hsn: null });
  });

  test('list, search and barcode image', async () => {
    const { body } = await staff.get('/sarees?search=kanchi');
    expect(body.total).toBe(1);
    expect((await staff.get('/sarees?search=.*')).body.total).toBe(0);
    const image = await staff.get(`/barcodes/${withDashes(barcode)}?type=qr`);
    expect(image.headers['content-type']).toMatch(/svg/);
  });

  test('generates a GST invoice with a copy of the details', async () => {
    const { status, body } = await staff.post('/invoices').send(sale(barcode));
    expect(status).toBe(201);
    expect(body.invoice_no).toMatch(/^IST\/20\d\d-\d\d\/001$/);
    expect(body.totals).toMatchObject({ taxable: 238096, cgst: 5952, sgst: 5952, igst: 0, total: 250000 });
    await staff.put(`/sarees/${sareeId}`).send(silkEdit({ purchase_price: 300000 }));
    expect((await staff.get(`/invoices/${body._id}`)).body.lines[0].price).toBe(250000);
    expect((await staff.post('/invoices').send(sale(barcode))).body.code).toBe('PRICE_CHANGED');
    await staff.put(`/sarees/${sareeId}`).send(silkEdit());
  });

  test('delivery to another state uses IGST', async () => {
    const customer = { name: 'Asha', phone: '9000000099', address: 'Bengaluru', state_code: '29' };
    const { body } = await staff.post('/invoices').send(sale(barcode, { customer, delivery_state_code: '29' }));
    expect(body.totals).toMatchObject({ igst: 11905, cgst: 0 });
  });

  test('discount limit', async () => {
    const items = [{ barcode, qty: 1, discount: 30000 }];
    const { body } = await staff.post('/invoices').send(sale(barcode, { items, expected_total: 220000 }));
    expect(body.message).toBe('The highest discount allowed on Kanchipuram Silk is ₹250.00.');
  });

  test('30 invoices at once get 30 numbers with no gaps', async () => {
    const results = await Promise.all(Array.from({ length: 30 }, () => staff.post('/invoices').send(sale(barcode))));
    const numbers = results.map((r) => Number(r.body.invoice_no.split('/').at(-1))).sort((a, b) => a - b);
    expect(numbers).toEqual(Array.from({ length: 30 }, (_, i) => i + 3));
  });

  test('the same request makes one invoice; changed items are refused', async () => {
    const request = sale(barcode);
    const results = await Promise.all(Array.from({ length: 10 }, () => staff.post('/invoices').send(request)));
    expect(new Set(results.map((r) => r.body.invoice_no)).size).toBe(1);
    const changed = { ...request, items: [{ barcode, qty: 2, discount: 0 }], expected_total: 500000 };
    expect((await staff.post('/invoices').send(changed)).body.code).toBe('REQUEST_ALREADY_USED');
  });

  test('hidden sarees cannot be scanned or sold', async () => {
    await staff.patch(`/sarees/${sareeId}/active`).send({ active: false });
    expect((await staff.get(`/sarees/barcode/${encodeURIComponent(barcode)}`)).body.code).toBe('SAREE_HIDDEN');
    expect((await staff.post('/invoices').send(sale(barcode))).body.code).toBe('SAREE_HIDDEN');
    await staff.patch(`/sarees/${sareeId}/active`).send({ active: true });
  });

  test('only the owner can cancel, once', async () => {
    const [invoice] = (await staff.get('/invoices?limit=1')).body.rows;
    const url = `/invoices/${invoice._id}/cancel`;
    expect((await staff.post(url).send({ reason: 'Wrong saree' })).status).toBe(403);
    expect((await owner.post(url).send({ reason: 'Wrong saree' })).body.status).toBe('cancelled');
    expect((await owner.post(url).send({ reason: 'Wrong saree' })).body.code).toBe('ALREADY_CANCELLED');
  });

  test('owner can change the customer, and the earlier details are kept', async () => {
    const { _id: id } = (await staff.post('/invoices').send(sale(barcode, { customer: { name: 'Asha', phone: '9000000098' } }))).body;
    const url = `/invoices/${id}/customer`;
    expect((await staff.put(url).send({ name: 'X' })).status).toBe(403);
    expect((await owner.put(url).send({ gstin: '27AAPFU0939F1ZV' })).body.fields.map((f) => f.field)).toEqual(['name', 'phone']);
    expect((await owner.put(url).send({ name: 'X', phone: '9000000009', total: 1 })).status).toBe(422);
    expect((await owner.put(url).send({ name: 'X', phone: '9000000009', gstin: '27AAPFU0939F1ZV' })).body.fields.map((f) => f.field)).toEqual(['address', 'state_code']);
    const changed = (await owner.put(url).send({ name: 'Asha Kulkarni', phone: '9000000009' })).body;
    expect(changed.customer).toEqual({ name: 'Asha Kulkarni', phone: '9000000009' });
    expect(changed.changes[0]).toMatchObject({ before: { name: 'Asha' }, by_name: 'owner@shop.test' });
    expect(changed.totals.total).toBe(250000);
  });

  test('a corrected bill gets a new number, keeps old prices and cancels the old bill', async () => {
    const old = (await staff.post('/invoices').send(sale(barcode))).body;
    await staff.put(`/sarees/${sareeId}`).send(silkEdit({ purchase_price: 300000 }));
    await staff.patch(`/sarees/${sareeId}/active`).send({ active: false });
    const request = sale(barcode, { replaces: old._id, items: [{ barcode, qty: 2, discount: 0 }], expected_total: 500000 });
    expect((await staff.post('/invoices').send(request)).status).toBe(403);
    const results = await Promise.all([1, 2, 3].map(() => owner.post('/invoices').send(request)));
    expect(new Set(results.map((r) => r.body.invoice_no)).size).toBe(1);
    expect(results[0].body).toMatchObject({ replaces_no: old.invoice_no, totals: { total: 500000 } });
    const after = (await staff.get(`/invoices/${old._id}`)).body;
    expect(after).toMatchObject({ status: 'cancelled', cancel_reason: `Replaced by ${results[0].body.invoice_no}` });
    expect((await owner.post('/invoices').send({ ...request, request_id: sale(barcode).request_id })).body.code).toBe('ALREADY_CANCELLED');
    expect((await owner.put(`/invoices/${old._id}/customer`).send({ name: 'X', phone: '9000000009' })).body.code).toBe('ALREADY_CANCELLED');
    await staff.put(`/sarees/${sareeId}`).send(silkEdit());
    await staff.patch(`/sarees/${sareeId}/active`).send({ active: true });
  });

  test('date filter uses Indian days', async () => {
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
    expect((await staff.get(`/invoices?from=${today}&to=${today}`)).body.total).toBeGreaterThan(30);
    expect((await staff.get('/invoices?from=2020-01-01&to=2020-01-02')).body.total).toBe(0);
  });

  test('photo upload replaces the photo and needs a login to view', async () => {
    const photo = await sharp({ create: { width: 30, height: 30, channels: 3, background: 'red' } }).jpeg().toBuffer();
    const { body } = await staff.post(`/sarees/${sareeId}/photo`).attach('photo', photo, 'a.jpg');
    expect((await staff.get(`/photos/${body.photo_key}`)).status).toBe(200);
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    expect((await staff.post(`/sarees/${sareeId}/photo`).attach('photo', svg, 'a.jpg')).status).toBe(422);
    expect((await staff.post(`/sarees/${sareeId}/photo`).attach('photo', Buffer.alloc(6e6), 'a.jpg')).status).toBe(422);
  });

  test('staff logins: owner only, last owner is protected, old sessions end', async () => {
    expect((await staff.get('/users')).status).toBe(403);
    const users = (await owner.get('/users')).body;
    expect(users[0].password_hash).toBeUndefined();
    const [ownerUser, staffUser] = ['owner', 'staff'].map((role) => users.find((u) => u.role === role));
    const change = (u, extra) => ({ name: u.name, login: u.login, role: u.role, active: true, ...extra });
    expect((await owner.put(`/users/${ownerUser._id}`).send(change(ownerUser, { role: 'staff' }))).body.code).toBe('LAST_OWNER');
    expect((await owner.get('/users')).status).toBe(200);
    await owner.put(`/users/${staffUser._id}`).send(change(staffUser, { active: false }));
    expect((await staff.get('/sarees')).status).toBe(401);
  });

  test('changing a password ends other sessions', async () => {
    const other = await server.signIn('owner@shop.test');
    const body = { current_password: PASSWORD, new_password: 'a new long password' };
    expect((await owner.post('/auth/password').send({ ...body, current_password: 'x' })).body.fields[0].field).toBe('current_password');
    expect((await owner.post('/auth/password').send(body)).status).toBe(204);
    expect((await other.get('/auth/me')).status).toBe(401);
  });
});
