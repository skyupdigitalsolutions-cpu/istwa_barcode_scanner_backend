import { BARCODE_PREFIX, fabricCode, formatRupees, isOldBarcode, sellingPriceFor } from '#shared';
import { AppError } from '../utils/AppError.js';
import { assertForSale } from '../utils/assertForSale.js';
import { duplicateError } from '../utils/duplicateError.js';
import { emptyAsNull } from '../utils/emptyAsNull.js';
import { rowRef } from '../utils/rowRef.js';

const OPTIONAL = ['sku', 'hsn', 'mrp', 'region', 'colour', 'purchase_price'];
const fieldError = (field, message) => new AppError(422, 'VALIDATION_FAILED', message, [{ field, message }]);

const notFound = () => new AppError(404, 'NOT_FOUND',
  'This saree was not found. It may have been changed; refresh the list.');

const REF_KEYS = ['name', 'sku', 'purchase_price', 'mrp', 'hsn', 'fabric', 'colour'];

export function sareeService({ runInTransaction, sarees, counters, settings, photos, logger }) {
  async function nextBarcode(fabric, session) {
    const code = fabricCode(fabric);
    const seq = await counters.next(`barcode:${code}`, session);
    return `${BARCODE_PREFIX}-${code}-${String(seq).padStart(3, '0')}`;
  }

  const renewBarcode = (saree) => runInTransaction(async (session) =>
    await sarees.replaceBarcode(saree, await nextBarcode(saree.fabric, session), session) ?? saree);

  // Purchase price plus margin. While the purchase price stays the same, the selling price stays too,
  // so a new margin does not change sarees whose stickers are already printed.
  async function sellingPrice({ purchase_price: cost, mrp }, before) {
    if (before && (cost ?? null) === (before.purchase_price ?? null)) return before.price;
    if (cost === undefined) throw fieldError('purchase_price', 'Purchase price is required');
    const { margin_rules: rules } = await settings.get();
    const price = sellingPriceFor(cost, rules);
    if (price === null) throw fieldError('purchase_price', `No margin is set for ${formatRupees(cost)}. Add it in Settings first`);
    if (mrp !== undefined && price > mrp) throw fieldError('mrp', `MRP is below the selling price of ${formatRupees(price)}`);
    return price;
  }

  async function change(id, values) {
    const saree = await sarees.update(id, values);
    if (!saree) throw notFound();
    return saree;
  }

  async function create(input, user, extra = {}) {
    const price = await sellingPrice(input);
    return runInTransaction((session) => insert({ ...input, ...extra, price }, user, session));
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
      if (!saree) throw notFound();
      return saree;
    },

    findForSale: async (barcode) => assertForSale(await sarees.findByBarcode(barcode), barcode),

    create,
    // For a receipt, where many sarees are saved together.
    insert,
    sellingPrice,

    // Every row gets its own answer, so one problem does not stop the others.
    async importMany(rows, user) {
      const results = [];
      for (const row of rows) results.push(await importOne(row, user));
      return { results };
    },

    async update(id, input) {
      const price = await sellingPrice(input, await this.get(id));
      const saree = await change(id, { ...emptyAsNull(OPTIONAL, input), price });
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
      if (!before) throw notFound();
      const saree = await sarees.changeStock(id, amount, session);
      if (!saree) throw new AppError(409, 'STOCK_CHANGED', `Only ${before.stock ?? 0} in stock now, so this many cannot be taken away. Please check again.`);
      logger.info({ event: 'stock_changed', barcode: saree.barcode, change: amount, stock: saree.stock, user_id: String(user.id) }, 'Stock changed');
      return saree;
    }),

    setActive: (id, active) => change(id, { active }),

    async setPhoto(id, buffer) {
      const before = await sarees.findById(id);
      if (!before) throw notFound();
      const saree = await change(id, { photo_key: await photos.save(buffer) });
      await photos.remove(before.photo_key);
      return saree;
    },
  };
}
