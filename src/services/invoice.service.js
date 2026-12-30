import { calculateInvoice, customerSchemaFor, formatRupees, LARGE_INVOICE, OWNER } from '#shared';
import { AppError } from '../utils/AppError.js';
import { assertForSale } from '../utils/assertForSale.js';
import { financialYear } from '../utils/financialYear.js';

const describe = (items) => JSON.stringify(items.map((i) => [i.barcode, i.qty, i.discount]));

function checkRepeat(existing, input) {
  if (describe(existing.lines) === describe(input.items)) return existing;
  throw new AppError(409, 'REQUEST_ALREADY_USED',
    `Invoice ${existing.invoice_no} was already generated with the earlier items. Check it in Invoices before generating again.`);
}

function checkDiscount(item, saree, maxDiscount) {
  const limit = Math.floor((saree.price * item.qty * maxDiscount) / 10000);
  if (item.discount > limit) {
    throw new AppError(403, 'DISCOUNT_NOT_ALLOWED',
      `The highest discount allowed on ${saree.name} is ${formatRupees(limit)}.`);
  }
}

const alreadyCancelled = (invoice) =>
  new AppError(409, 'ALREADY_CANCELLED', `Invoice ${invoice.invoice_no} is already cancelled, so it cannot be changed.`);

export function invoiceService({ runInTransaction, sarees, invoices, counters, settings, logger }) {
  // A corrected bill keeps the prices of the old one. All other prices come from the saree list.
  async function loadLines(items, maxDiscount, oldLines, session) {
    const lines = [];
    for (const item of items) {
      const old = oldLines.find((line) => line.barcode === item.barcode);
      const saree = old ? { ...old, _id: old.saree_id }
        : assertForSale(await sarees.findByBarcode(item.barcode, session), item.barcode);
      checkDiscount(item, saree, maxDiscount);
      lines.push({ saree_id: saree._id, barcode: saree.barcode, name: saree.name, hsn: saree.hsn,
        price: saree.price, gst_bp: saree.gst_bp, qty: item.qty, discount: item.discount });
    }
    return lines;
  }

  async function findReplaced(id, user, session) {
    if (!id) return null;
    if (user.role !== OWNER) throw new AppError(403, 'NOT_ALLOWED', 'Only the owner can correct an invoice.');
    const old = await invoices.findById(id, session);
    if (!old) throw new AppError(404, 'NOT_FOUND', 'The invoice to correct was not found.');
    if (old.status !== 'active') throw alreadyCancelled(old);
    return old;
  }

  return {
    list: (query) => invoices.list(query),

    async get(id) {
      const invoice = await invoices.findById(id);
      if (!invoice) throw new AppError(404, 'NOT_FOUND', 'This invoice was not found.');
      return invoice;
    },

    create: (input, user) => runInTransaction(async (session) => {
      const existing = await invoices.findByRequestId(input.request_id, session);
      if (existing) return checkRepeat(existing, input);

      const shop = await settings.get(session);
      if (!shop.configured) {
        throw new AppError(409, 'SETTINGS_REQUIRED', 'The owner must fill in the shop settings before invoices can be generated.');
      }
      const old = await findReplaced(input.replaces, user, session);
      const lines = await loadLines(input.items, shop.max_discount_bp, old?.lines ?? [], session);
      const supplyState = input.delivery_state_code ?? shop.state_code;
      const result = calculateInvoice(lines, supplyState !== shop.state_code);
      if (result.totals.total !== input.expected_total) {
        throw new AppError(409, 'PRICE_CHANGED', 'A price has changed. Check the new total, then generate again.');
      }

      const now = new Date();
      const year = financialYear(now);
      const seq = await counters.next(`invoice:${year}`, session);
      const invoice = await invoices.insert({
        request_id: input.request_id, status: 'active',
        invoice_no: `${shop.invoice_prefix}/${year}/${String(seq).padStart(5, '0')}`,
        shop: { name: shop.name, address: shop.address, phone: shop.phone, gstin: shop.gstin,
          state_code: shop.state_code, logo_key: shop.logo_key },
        customer: input.customer, supply_state_code: supplyState, ...result,
        created_by: user.id, created_by_name: user.name, created_at: now,
        ...(old && { replaces_id: old._id, replaces_no: old.invoice_no }),
      }, session);
      if (old) {
        await invoices.cancel(old._id, { cancel_reason: `Replaced by ${invoice.invoice_no}`, replaced_by_id: invoice._id,
          cancelled_by: user.id, cancelled_by_name: user.name, cancelled_at: now }, session);
      }
      return invoice;
    }),

    async changeCustomer(id, customer, user) {
      const before = await this.get(id);
      const isNeeded = before.totals.total >= LARGE_INVOICE || before.supply_state_code !== before.shop.state_code;
      const { error } = customerSchemaFor(isNeeded).safeParse(customer);
      if (error) {
        throw new AppError(422, 'VALIDATION_FAILED', 'Please correct the marked fields',
          error.issues.map((issue) => ({ field: issue.path.join('.'), message: issue.message })));
      }
      const invoice = await invoices.changeCustomer(id, customer,
        { at: new Date(), by: user.id, by_name: user.name, before: before.customer });
      if (!invoice) throw alreadyCancelled(before);
      logger.info({ event: 'invoice_customer_changed', invoice_no: invoice.invoice_no, user_id: String(user.id) }, 'Invoice customer changed');
      return invoice;
    },

    async cancel(id, reason, user) {
      const invoice = await invoices.cancel(id, { cancel_reason: reason, cancelled_by: user.id,
        cancelled_by_name: user.name, cancelled_at: new Date() });
      if (!invoice) throw alreadyCancelled(await this.get(id));
      logger.info({ event: 'invoice_cancelled', invoice_no: invoice.invoice_no, user_id: String(user.id) }, 'Invoice cancelled');
      return invoice;
    },
  };
}
