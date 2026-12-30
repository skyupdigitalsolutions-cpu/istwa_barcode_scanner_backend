import { sellingPriceFor } from '#shared';
import { AppError } from '../utils/AppError.js';
import { rowRef } from '../utils/rowRef.js';

const REF_KEYS = ['date', 'code', 'qty', 'price', 'supplier', 'invoice_no', 'note'];

export function purchaseService({ runInTransaction, sarees, purchases, settings, logger }) {
  // A new purchase price gives a new selling price. It stays as it is without a margin, or if it would be above the MRP.
  function newPrices(saree, cost, rules) {
    if (cost === undefined || cost === saree.purchase_price) return {};
    const price = sellingPriceFor(cost, rules);
    const isUsable = price !== null && price !== saree.price && (!saree.mrp || price <= saree.mrp);
    return { purchase_price: cost, ...(isUsable && { price }) };
  }

  const create = async (input, user, ref) => {
    const { margin_rules: rules } = await settings.get();
    return runInTransaction((session) => save(input, user, ref, rules, session));
  };

  async function save({ code, ...input }, user, ref, rules, session) {
    const saree = await sarees.findByCode(code, session);
    if (!saree) {
      const message = `No saree has the code ${code}`;
      throw new AppError(422, 'VALIDATION_FAILED', message, [{ field: 'code', message }]);
    }
    const prices = newPrices(saree, input.price, rules);
    const purchase = await purchases.insert({ ...input, saree_id: saree._id, barcode: saree.barcode, name: saree.name,
      ...(prices.price && { old_selling_price: saree.price, new_selling_price: prices.price }), ...(ref && { ref }), created_by: user.id, created_by_name: user.name, created_at: new Date() }, session);
    await sarees.changeStock(saree._id, input.qty, session);
    if (prices.purchase_price !== undefined) await sarees.setPrices(saree._id, prices, session);
    return purchase;
  }

  async function importOne(row, user) {
    const ref = rowRef(row, REF_KEYS);
    const existing = await purchases.findByRef(ref);
    if (existing) return { status: 'existing', purchase: existing };
    try {
      return { status: 'added', purchase: await create(row, user, ref) };
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      return { status: 'problem', message: error.message };
    }
  }

  return {
    list: (query) => purchases.list(query),
    create: (input, user) => create(input, user),

    async importMany(rows, user) {
      const results = [];
      for (const row of rows) results.push(await importOne(row, user));
      return { results };
    },

    // Takes the pieces out of stock again. Not possible when they are already sold.
    remove: (id, user) => runInTransaction(async (session) => {
      const purchase = await purchases.findById(id, session);
      if (!purchase) throw new AppError(404, 'NOT_FOUND', 'This purchase was not found. Refresh the list.');
      if (!await sarees.changeStock(purchase.saree_id, -purchase.qty, session)) {
        throw new AppError(409, 'ALREADY_SOLD', `Some of these pieces of ${purchase.name} are already sold, so this purchase cannot be removed.`);
      }
      await purchases.remove(id, session);
      logger.info({ event: 'purchase_removed', barcode: purchase.barcode, qty: purchase.qty, user_id: String(user.id) }, 'Purchase removed');
    }),
  };
}
