import { AppError } from '../utils/AppError.js';

const notFound = () => new AppError(404, 'NOT_FOUND', 'This is no longer in the recycle bin. Refresh the page.');
const refuse = (message) => new AppError(409, 'CANNOT_RESTORE', message);

const TAKEN = {
  saree: 'Another saree uses the same design code now. Change it there first, then restore this one.',
  customer: 'A customer with this mobile number is already in your list, so this one cannot be restored.',
  purchase: 'This purchase was entered again after it was deleted, so it cannot be restored.',
};

export function trashService({ runInTransaction, trash, sarees, purchases, notebooks, logger }) {
  async function find(id, session) {
    const item = await trash.findById(id, session);
    if (!item) throw notFound();
    return item;
  }

  const RESTORE = {
    saree: (item, session) => sarees.restore(item.saree_id, session),
    customer: (item, session) => trash.putBack(item, session),
    notebook: (item, session) => trash.putBack(item, session),
    async note(item, session) {
      if (!await notebooks.findById(item.notebook_id, session)) throw refuse('The notebook of this note is deleted too. Restore the notebook first.');
      await trash.putBack(item, session);
    },
    // Its pieces go into the stock again.
    async purchase(item, session) {
      if (await purchases.isEnteredAgain(item, session)) throw refuse(TAKEN.purchase);
      const [purchase] = await trash.putBack(item, session);
      await sarees.changeStock(purchase.saree_id, purchase.qty, session);
    },
  };

  return {
    list: (query) => trash.list(query),

    async restore(id, user) {
      const item = await runInTransaction(async (session) => {
        const found = await find(id, session);
        await RESTORE[found.type](found, session).catch((error) => {
          throw error.code === 11000 ? refuse(TAKEN[found.type]) : error;
        });
        await trash.erase(id, session);
        return found;
      });
      logger.info({ event: 'restored', type: item.type, user_id: String(user.id) }, 'Restored from the recycle bin');
      return { type: item.type, name: item.name };
    },

    // Old bills belong to their sarees, so those are never erased.
    async erase(id, user) {
      const { type } = await find(id);
      if (type === 'saree') throw new AppError(409, 'NOT_ALLOWED', 'Sarees stay in the recycle bin, because old bills belong to them.');
      await runInTransaction((session) => trash.erase(id, session));
      logger.info({ event: 'erased', type, user_id: String(user.id) }, 'Deleted for good');
    },
  };
}
