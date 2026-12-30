import { AppError } from '../utils/AppError.js';
import { rowRef } from '../utils/rowRef.js';

const REF_KEYS = ['date', 'code', 'qty', 'price', 'supplier', 'invoice_no', 'note'];

export function purchaseService({ runInTransaction, sarees, purchases, logger }) {
  const create = ({ code, ...input }, user, ref) => runInTransaction(async (session) => {
    const saree = await sarees.findByCode(code, session);
    if (!saree) {
      const message = `No saree has the code ${code}`;
      throw new AppError(422, 'VALIDATION_FAILED', message, [{ field: 'code', message }]);
    }
    const purchase = await purchases.insert({ ...input, saree_id: saree._id, barcode: saree.barcode, name: saree.name,
      ...(ref && { ref }), created_by: user.id, created_by_name: user.name, created_at: new Date() }, session);
    await sarees.changeStock(saree._id, input.qty, session);
    if (input.price !== undefined) await sarees.setPurchasePrice(saree._id, input.price, session);
    return purchase;
  });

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
