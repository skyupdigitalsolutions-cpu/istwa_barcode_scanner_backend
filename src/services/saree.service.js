import { BARCODE_PREFIX, fabricCode, formatRupees, isOldBarcode, mrpFor, sellingPriceFor } from '#shared';
import { AppError } from '../utils/AppError.js';
import { assertForSale } from '../utils/assertForSale.js';
import { duplicateError } from '../utils/duplicateError.js';
import { emptyAsNull } from '../utils/emptyAsNull.js';
import { rowRef } from '../utils/rowRef.js';
import { trashItem } from '../utils/trashItem.js';

const OPTIONAL = ['sku', 'hsn', 'mrp', 'region', 'colour', 'purchase_price'];
const fieldError = (field, message) => new AppError(422, 'VALIDATION_FAILED', message, [{ field, message }]);

const notFound = () => new AppError(404, 'NOT_FOUND',
  'This saree was not found. It may have been changed; refresh the list.');

const REF_KEYS = ['name', 'sku', 'purchase_price', 'mrp', 'hsn', 'fabric', 'colour'];

export function sareeService({ runInTransaction, sarees, counters, settings, photos, trash, logger }) {
  async function nextBarcode(fabric, session) {
    const code = fabricCode(fabric);
    const seq = await counters.next(`barcode:${code}`, session);
    return `${BARCODE_PREFIX}-${code}-${String(seq).padStart(3, '0')}`;
  }

  const renewBarcode = (saree) => runInTransaction(async (session) =>
    await sarees.replaceBarcode(saree, await nextBarcode(saree.fabric, session), session) ?? saree);

  // Purchase price plus margin. While the purchase price stays the same, the selling price stays too,
  // so a new margin does not change sarees whose stickers are already printed.
  function sellingPrice(cost, rules, before) {
    if (before && (cost ?? null) === (before.purchase_price ?? null)) return before.price;
    if (cost === undefined) throw fieldError('purchase_price', 'Purchase price is required');
    const price = sellingPriceFor(cost, rules);
    if (price === null) throw fieldError('purchase_price', `No margin is set for ${formatRupees(cost)}. Add it in Settings first`);
    return price;
  }

  // A typed MRP is kept. An empty one is worked out from the selling price, and "mrp_auto" remembers that,
  // so it can follow a new selling price later. While the selling price stays the same, the MRP stays too.
  async function pricesFor({ purchase_price: cost, mrp }, before) {
    const { margin_rules: rules } = await settings.get();
    const price = sellingPrice(cost, rules, before);
    if (mrp !== undefined) {
      if (price > mrp && !(before && before.price === price && before.mrp === mrp)) throw fieldError('mrp', `MRP is below the selling price of ${formatRupees(price)}`);
      return { price, mrp, mrp_auto: false };
    }
    const isSame = before?.mrp_auto && before.mrp && before.price === price;
    return { price, mrp: isSame ? before.mrp : mrpFor(cost, price, rules), mrp_auto: true };
  }

  async function change(id, values) {
    const saree = await sarees.update(id, values);
    if (!saree) throw notFound();
    return saree;
  }

  async function create(input, user, extra = {}) {
    const prices = await pricesFor(input);
    return runInTransaction((session) => insert({ ...input, ...extra, ...prices }, user, session));
  }

  async function insert(values, user, session) {
    const now = new Date();
    return sarees.insert({ barcode: await nextBarcode(values.fabric, session), ...emptyAsNull(OPTIONAL, values),
      photo_key: null, active: true, created_by: user.id, created_at: now, updated_at: now }, session);
  }

  async function importOne(row, user) {
    // Region came later. Sheets without it keep their old mark, so they are not imported twice.
    const ref = rowRef(row, row.region ? [...REF_KEYS, 'region'] : REF_KEYS);
    const existing = await sarees.findByImportRef(ref);
    if (existing) return { status: 'existing', saree: existing };
    try {
      return { status: 'added', saree: await create(row, user, { import_ref: ref }) };
    } catch (error) {
      const known = error instanceof AppError ? error : duplicateError(error);
      if (!known) throw error;
      const [field] = known.fields;
      return { status: 'problem', message: field?.message ?? known.message };
    }
  }

  return {
    async list({ stock, ...query }) {
      if (stock !== 'low') return sarees.list(query);
      const { low_stock_limit: stockLimit } = await settings.get();
      return Number.isInteger(stockLimit) ? sarees.list({ ...query, stockLimit }) : { rows: [], total: 0 };
    },

    async get(id) {
      const saree = await sarees.findById(id);
      if (!saree || saree.deleted) throw notFound();
      return saree;
    },

    findForSale: async (barcode) => assertForSale(await sarees.findByBarcode(barcode), barcode),

    create,
    // For a receipt, where many sarees are saved together.
    insert,
    pricesFor,

    // For sarees saved before the MRP was set up. An MRP that is already there is never changed.
    async fillMrp(user) {
      const { margin_rules: rules } = await settings.get();
      const found = (await sarees.findWithoutMrp()).map(({ _id, purchase_price: cost, price }) => ({ _id, price, mrp: mrpFor(cost, price, rules) })).filter(({ mrp }) => mrp);
      const count = found.length > 0 ? await sarees.setMissingMrp(found) : 0;
      logger.info({ event: 'mrp_filled', count, user_id: String(user.id) }, 'MRP added to sarees');
      return { count };
    },

    // Every row gets its own answer, so one problem does not stop the others.
    async importMany(rows, user) {
      const results = [];
      for (const row of rows) results.push(await importOne(row, user));
      return { results };
    },

    async update(id, input) {
      const prices = await pricesFor(input, await this.get(id));
      const saree = await change(id, { ...emptyAsNull(OPTIONAL, input), ...prices });
      return isOldBarcode(saree.barcode) ? renewBarcode(saree) : saree;
    },

    // Runs when the server starts. Sarees without a usable fabric get their new barcode when the fabric is filled in.
    async renewOldBarcodes() {
      await sarees.replaceSlashes();
      const old = (await sarees.findWithOldBarcode()).filter((saree) => fabricCode(saree.fabric));
      for (const saree of old) await renewBarcode(saree);
      if (old.length > 0) logger.info(`${old.length} sarees got a new barcode. Their old stickers still work.`);
    },

    changeStock: (id, amount, user) => runInTransaction(async (session) => {
      const before = await sarees.findById(id, session);
      if (!before || before.deleted) throw notFound();
      const saree = await sarees.changeStock(id, amount, session);
      if (!saree) throw new AppError(409, 'STOCK_CHANGED', `Only ${before.stock ?? 0} in stock now, so this many cannot be taken away. Please check again.`);
      logger.info({ event: 'stock_changed', barcode: saree.barcode, change: amount, stock: saree.stock, user_id: String(user.id) }, 'Stock changed');
      return saree;
    }),

    setActive: (id, active) => change(id, { active }),

    // To the recycle bin. Old bills keep the saree, and its number is never given to another one.
    remove: (id, user) => runInTransaction(async (session) => {
      const saree = await sarees.findById(id, session);
      if (!saree || saree.deleted) throw notFound();
      await sarees.markDeleted(saree, session);
      await trash.add(trashItem('saree', { name: saree.name, detail: `${saree.barcode}, ${saree.stock ?? 0} in stock`, saree_id: saree._id }, user), session);
      logger.info({ event: 'saree_removed', barcode: saree.barcode, user_id: String(user.id) }, 'Saree moved to the recycle bin');
    }),

    async setPhoto(id, buffer) {
      const before = await sarees.findById(id);
      if (!before) throw notFound();
      const saree = await change(id, { photo_key: await photos.save(buffer) });
      await photos.remove(before.photo_key);
      return saree;
    },
  };
}
