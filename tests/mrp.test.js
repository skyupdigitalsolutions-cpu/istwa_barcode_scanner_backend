import { expect, test } from 'vitest';
import { mrpFor, sellingPriceFor } from '#shared';
import { shop, silk, silkEdit, startServer } from './helpers.js';

test('the MRP is worked out from the selling price, unless it is typed', async () => {
  const server = await startServer();
  await server.addUser('owner@shop.test', 'owner');
  const owner = await server.signIn('owner@shop.test');
  const base = { ...silk, sku: '', purchase_price: 100000 };
  const old = (await owner.post('/sarees').send(base)).body;
  const typedOld = (await owner.post('/sarees').send({ ...base, name: 'Typed', mrp: 150000 })).body;
  expect([old.mrp, typedOld.mrp, typedOld.mrp_auto]).toEqual([null, 150000, false]);

  const rules = (value) => owner.put('/settings').send({ ...shop, margin_rules: [{ from: 0, to: 200000, type: 'amount', value: 0, mrp_type: 'percent', mrp_value: value },
    { from: 200100, to: 500000, type: 'amount', value: 0, mrp_type: 'amount', mrp_value: 50000 }, { from: 500100, type: 'percent', value: 1000 }] });
  expect((await rules(2000)).body.margin_rules[2]).toEqual({ from: 500100, type: 'percent', value: 1000, mrp_type: 'percent' });
  const add = async (extra) => (await owner.post('/sarees').send({ ...base, ...extra })).body;
  const auto = await add({ name: 'Auto' });
  expect([auto.price, auto.mrp, auto.mrp_auto]).toEqual([100000, 120000, true]);
  expect((await add({ name: 'Amount', purchase_price: 300000 })).mrp).toBe(350000);
  expect((await add({ name: 'No range', purchase_price: 900000 })).mrp).toBeNull();
  expect((await add({ name: 'Own', mrp: 199900 })).mrp).toBe(199900);

  await rules(5000);
  const edit = async (id, extra) => (await owner.put(`/sarees/${id}`).send(silkEdit({ sku: '', purchase_price: 100000, ...extra }))).body;
  expect((await edit(auto._id, { colour: 'Red' })).mrp).toBe(120000);
  expect((await edit(auto._id, { purchase_price: 110000 })).mrp).toBe(165000);
  expect((await edit(auto._id, { purchase_price: 110000, mrp: 100 })).fields[0].field).toBe('mrp');

  expect((await owner.post('/sarees/fill-mrp').send({})).body).toEqual({ count: 1 });
  const get = async (id) => (await owner.get(`/sarees/${id}`)).body;
  expect([(await get(old._id)).mrp, (await get(typedOld._id)).mrp]).toEqual([150000, 150000]);
  expect((await owner.post('/sarees/fill-mrp').send({})).body).toEqual({ count: 0 });

  // A new purchase price moves a worked-out MRP, but not a typed one.
  const buy = (saree, price) => owner.post('/purchases').send({ date: '2026-07-01', code: saree.barcode, qty: 1, price });
  expect((await buy(auto, 160000)).status).toBe(201);
  expect(await get(auto._id)).toMatchObject({ price: 160000, mrp: 240000 });
  await buy(typedOld, 140000);
  await buy(typedOld, 160000);
  expect(await get(typedOld._id)).toMatchObject({ price: 140000, mrp: 150000 });
  await server.stop();
}, 60000);

test('the MRP margin is added to the selling price of the same range', () => {
  const rules = [{ from: 0, to: 100000, type: 'percent', value: 5000, mrp_type: 'percent', mrp_value: 2000 }, { from: 100100, type: 'percent', value: 5000 }];
  expect(mrpFor(60000, sellingPriceFor(60000, rules), rules)).toBe(108000);
  expect([mrpFor(200000, 300000, rules), mrpFor(undefined, 300000, rules), mrpFor(60000, null, rules)]).toEqual([null, null, null]);
});
