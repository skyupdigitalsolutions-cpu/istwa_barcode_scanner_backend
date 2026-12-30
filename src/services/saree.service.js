import { createHash } from 'node:crypto';
import { AppError } from '../utils/AppError.js';
import { assertForSale } from '../utils/assertForSale.js';
import { duplicateError } from '../utils/duplicateError.js';

const FIRST_BARCODE = 1000000000;
const OPTIONAL = { sku: null, mrp: null, fabric: null, colour: null };

const notFound = () => new AppError(404, 'NOT_FOUND',
  'This saree was not found. It may have been changed; refresh the list.');

// The same row always gives the same value, so importing a file twice does not add its sarees twice.
function importRef(row) {
  const parts = ['name', 'sku', 'price', 'mrp', 'hsn', 'gst_bp', 'fabric', 'colour'].map((key) => row[key] ?? null);
  return createHash('sha256').update(JSON.stringify(parts).toLowerCase()).digest('hex');
}

export function sareeService({ runInTransaction, sarees, counters, settings, photos }) {
  async function checkGstRate(rate) {
    const { gst_rates: rates } = await settings.get();
    if (rates.includes(rate)) return;
    const message = 'Choose a GST rate from the list in Settings';
    throw new AppError(422, 'VALIDATION_FAILED', message, [{ field: 'gst_bp', message }]);
  }

  async function change(id, values) {
    const saree = await sarees.update(id, values);
    if (!saree) throw notFound();
    return saree;
  }

  async function create(input, user, extra = {}) {
    await checkGstRate(input.gst_bp);
    return runInTransaction(async (session) => {
      const seq = await counters.next('barcode', session);
      const now = new Date();
      return sarees.insert({ barcode: String(FIRST_BARCODE + seq), ...OPTIONAL, ...input, ...extra,
        photo_key: null, active: true, created_by: user.id, created_at: now, updated_at: now }, session);
    });
  }

  async function importOne(row, user) {
    const ref = importRef(row);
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
    list: (query) => sarees.list(query),

    async get(id) {
      const saree = await sarees.findById(id);
      if (!saree) throw notFound();
      return saree;
    },

    findForSale: async (barcode) => assertForSale(await sarees.findByBarcode(barcode), barcode),

    create,

    // Every row gets its own answer, so one problem does not stop the others.
    async importMany(rows, user) {
      const results = [];
      for (const row of rows) results.push(await importOne(row, user));
      return { results };
    },

    async update(id, input) {
      await checkGstRate(input.gst_bp);
      return change(id, { ...OPTIONAL, ...input });
    },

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
