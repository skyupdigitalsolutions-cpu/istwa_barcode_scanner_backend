import { gstOn, mrpFor, sellingPriceFor } from '#shared';
import { AppError } from '../utils/AppError.js';
import { rowRef } from '../utils/rowRef.js';
import { trashItem } from '../utils/trashItem.js';

const REF_KEYS = ['date', 'code', 'qty', 'price', 'supplier', 'invoice_no', 'note'];

export function purchaseService({ runInTransaction, sarees, sareeService, purchases, settings, trash, logger }) {
  // A new purchase price gives a new selling price. It stays as it is without a margin, or if it would be above an MRP that was typed.
  // An MRP that was worked out follows the new selling price.
  function newPrices(saree, cost, rules) {
    if (cost === undefined || cost === saree.purchase_price) return {};
    const price = sellingPriceFor(cost, rules);
    const isTyped = Boolean(saree.mrp) && !saree.mrp_auto;
    const isUsable = price !== null && price !== saree.price && (!isTyped || price <= saree.mrp);
    return { purchase_price: cost, ...(isUsable && { price, ...(!isTyped && { mrp: mrpFor(cost, price, rules), mrp_auto: true }) }) };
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
    return addToStock(saree, input, user, { ref }, rules, session);
  }

  // "price" is before GST. "cost" is what one piece costs the shop: with GST only when the person chose that on a receipt.
  async function addToStock(saree, { gst_bp: gstBp, ...input }, user, { ref, cost = input.price, ...extra }, rules, session) {
    const prices = newPrices(saree, cost, rules);
    const gst = gstBp > 0 && { gst_bp: gstBp, gst: gstOn(input.price * input.qty, gstBp) };
    const purchase = await purchases.insert({ ...input, ...gst, saree_id: saree._id, barcode: saree.barcode, name: saree.name,
      ...(prices.price && { old_selling_price: saree.price, new_selling_price: prices.price }), ...(ref && { ref }), ...extra, created_by: user.id, created_by_name: user.name, created_at: new Date() }, session);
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

  const toResult = async (purchase, session) => ({ saree: await sarees.findById(purchase.saree_id, session), qty: purchase.qty,
    is_new: Boolean(purchase.is_new_saree), old_selling_price: purchase.old_selling_price });

  // Works out every selling price before anything is saved, so one wrong row saves nothing.
  async function priceRows(rows, gstInCost) {
    const priced = [];
    for (const [index, line] of rows.entries()) {
      const row = { ...line, cost: line.price + gstOn(line.price, gstInCost) };
      if (row.saree_id) priced.push(row);
      else {
        const prices = await sareeService.pricesFor({ purchase_price: row.cost }).catch((error) => {
          throw new AppError(error.status, error.code, error.message, [{ field: `rows.${index}.price`, message: error.message }]);
        });
        priced.push({ ...row, prices });
      }
    }
    return priced;
  }

  async function receiveRow({ saree_id: id, name, region, fabric, hsn, qty, price, cost, prices }, details, user, rules, session) {
    const saree = id ? await sarees.findById(id, session)
      : await sareeService.insert({ name, region, fabric, hsn, purchase_price: cost, ...prices, stock: 0 }, user, session);
    if (!saree || saree.deleted) throw new AppError(409, 'NOT_FOUND', `${name} was not found in your sarees. Add it as a new saree.`);
    const { ref, receipt_id, ...input } = details;
    return addToStock(saree, { ...input, qty, price }, user, { ref, cost, receipt_id, is_new_saree: !id }, rules, session);
  }

  return {
    // A whole receipt: new sarees are created, and all pieces go into stock. All of it is saved, or nothing.
    async receive({ id, rows, add_gst: isGstInCost, ...details }, user) {
      const priced = await priceRows(rows, isGstInCost ? details.gst_bp : 0);
      const { margin_rules: rules } = await settings.get();
      return runInTransaction(async (session) => {
        let saved = await purchases.findByReceipt(id, session);
        if (saved.length === 0) {
          const same = details.invoice_no && await purchases.findByInvoice(details.supplier, details.invoice_no, session);
          if (same) {
            const message = `Invoice ${details.invoice_no} is already in Purchases, so its pieces are already in stock`;
            throw new AppError(409, 'RECEIPT_EXISTS', message, [{ field: 'invoice_no', message }]);
          }
          saved = [];
          for (const [index, row] of priced.entries()) {
            const ref = `${id}/${String(index).padStart(3, '0')}`;
            saved.push(await receiveRow(row, { ...details, ref, receipt_id: id }, user, rules, session));
          }
          logger.info({ event: 'receipt_saved', rows: rows.length, user_id: String(user.id) }, 'Receipt saved');
        }
        const results = [];
        for (const purchase of saved) results.push(await toResult(purchase, session));
        return { results };
      });
    },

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
      const { _id, name, qty, supplier, receipt_id: receiptId, invoice_no: invoiceNo } = purchase;
      const detail = [`${qty} pieces`, purchase.barcode, supplier, invoiceNo].filter(Boolean).join(', ');
      await trash.move(trashItem('purchase', { name, detail, supplier: supplier ?? null, receipt_id: receiptId ?? null, invoice_no: invoiceNo ?? null }, user), [['purchases', { _id }]], session);
      logger.info({ event: 'purchase_removed', barcode: purchase.barcode, qty: purchase.qty, user_id: String(user.id) }, 'Purchase moved to the recycle bin');
    }),
  };
}
