import { billName, calculateInvoice, customerSchemaFor, formatRupees, gstRateFor, isWithGst, LARGE_INVOICE, OWNER, sumPayments, withDashes } from '#shared';
import { AppError } from '../utils/AppError.js';
import { assertForSale } from '../utils/assertForSale.js';
import { financialYear } from '../utils/financialYear.js';
import { invoiceNumber } from '../utils/invoiceNumber.js';

const describeItem = ({ barcode, manual, ...line }) => {
  if (!manual) return withDashes(barcode);
  const { name, price } = manual === true ? line : manual;
  return [name, price];
};
const describe = (items, lines) =>
  JSON.stringify(items.map((i, index) => [describeItem(i), i.qty, i.discount, i.gst_bp ?? lines[index]?.gst_bp]));

function checkRepeat(existing, input) {
  if (describe(existing.lines, []) === describe(input.items, existing.lines)) return existing;
  throw new AppError(409, 'REQUEST_ALREADY_USED',
    `${billName(existing)} was already saved with the earlier items. Check it in Invoices before saving again.`);
}

function checkDiscount(item, saree, maxDiscount) {
  const limit = Math.floor((saree.price * item.qty * maxDiscount) / 10000);
  if (item.discount > limit) {
    throw new AppError(403, 'DISCOUNT_NOT_ALLOWED',
      `The highest discount allowed on ${saree.name} is ${formatRupees(limit)}.`);
  }
}

// The rate chosen on the bill must be one of the shop's rates, or the rate the old bill already had.
function pickRate(item, saree, shop) {
  const rate = item.gst_bp ?? gstRateFor({ gst_bp: saree.gst_bp, fixed: Boolean(saree.saree_id) }, shop);
  if (shop.gst_rates.includes(rate) || (saree.saree_id && rate === saree.gst_bp)) return rate;
  throw new AppError(422, 'VALIDATION_FAILED', `Choose a GST rate from Settings for ${saree.name}`);
}

// An item typed on the bill: it is not in the saree list, so it has no stock.
function manualLine({ manual, ...item }, shop, oldLines) {
  checkDiscount(item, manual, shop.max_discount_bp);
  const isOldRate = oldLines.some((line) => line.manual && line.gst_bp === item.gst_bp);
  return { saree_id: null, barcode: null, manual: true, is_saree: manual.is_saree, name: manual.name, hsn: manual.hsn ?? null, price: manual.price,
    gst_bp: isOldRate ? item.gst_bp : pickRate(item, manual, shop), qty: item.qty, discount: item.discount, stock_counted: false };
}

// A bill from before the rule "every bill has GST" gets the usual rate when it is corrected.
const linesToCorrect = (old) => (old && !isWithGst(old) ? old.lines.map((line) => ({ ...line, gst_bp: null })) : old?.lines ?? []);

const alreadyCancelled = (invoice) =>
  new AppError(409, 'ALREADY_CANCELLED', `${billName(invoice)} is already cancelled, so it cannot be changed.`);

export function invoiceService({ runInTransaction, sarees, invoices, counters, settings, stock, followUps, logger }) {
  // A corrected bill keeps the prices of the old one. All other prices come from the saree list.
  async function loadLines(items, shop, oldLines, session) {
    const lines = [];
    for (const item of items) {
      if (item.manual) {
        if (!oldLines.some((line) => line.manual && line.name === item.manual.name)) await stock.assertNotInList(item.manual.name, session);
        lines.push(manualLine(item, shop, oldLines));
        continue;
      }
      const old = oldLines.find((line) => !line.manual && withDashes(line.barcode) === item.barcode);
      const saree = old ? { ...old, _id: old.saree_id, stock_counted: Boolean(old.stock_counted) }
        : assertForSale(await sarees.findByBarcode(item.barcode, session), item.barcode);
      checkDiscount(item, saree, shop.max_discount_bp);
      lines.push({ saree_id: saree._id, barcode: item.barcode, name: saree.name, hsn: saree.hsn,
        price: saree.price, gst_bp: pickRate(item, saree, shop), qty: item.qty, discount: item.discount,
        stock_counted: saree.stock_counted ?? Number.isInteger(saree.stock) });
    }
    return lines;
  }

  async function findReplaced(id, user, session) {
    if (!id) return null;
    if (user.role !== OWNER) throw new AppError(403, 'NOT_ALLOWED', 'Only the owner can correct an invoice.');
    const old = await invoices.findById(id, session);
    if (!old) throw new AppError(404, 'NOT_FOUND', 'The invoice to correct was not found.');
    if (old.status === 'cancelled') throw alreadyCancelled(old);
    return old;
  }

  const toPayment = (payment, user, now) => ({ ...payment, at: now, by: user.id, by_name: user.name });

  // The invoice number is given only when the full amount is received, so the numbers stay in order.
  // Only unpaid sales from before the rule "every bill has GST" can still be without it. They keep their own series, ISTN/2026-27/001.
  async function issueInvoice(prefix, now, session, withGst = true) {
    const year = financialYear(now);
    const seq = await counters.next(withGst ? `invoice:${year}` : `invoice-no-gst:${year}`, session);
    return { status: 'active', invoice_no: invoiceNumber(withGst ? prefix : `${prefix}N`, year, seq), issued_at: now };
  }

  const waitForPayment = async (session) =>
    ({ status: 'pending', sale_no: `SALE-${String(await counters.next('sale', session)).padStart(5, '0')}` });

  // The bill is already saved here, so a problem with the customer list must not look like a failed bill.
  async function withCustomer(invoice, followUp, user) {
    try {
      await followUps.saveWithBill(invoice, followUp, user);
      return invoice;
    } catch (error) {
      logger.error({ err: error, bill: billName(invoice) }, 'Customer of a bill was not saved');
      return { ...invoice, customer_saved: false };
    }
  }

  const createBill = (input, user) => runInTransaction(async (session) => {
    const existing = await invoices.findByRequestId(input.request_id, session);
    if (existing) return checkRepeat(existing, input);

    const shop = await settings.get(session);
    if (!shop.configured) {
      throw new AppError(409, 'SETTINGS_REQUIRED', 'The owner must fill in the shop settings before invoices can be generated.');
    }
    const old = await findReplaced(input.replaces, user, session);
    const lines = await loadLines(input.items, shop, linesToCorrect(old), session);
    const supplyState = input.delivery_state_code ?? shop.state_code;
    // A corrected bill keeps the way its prices were meant. Bills from before this choice had GST inside the price.
    const gstAdded = old ? Boolean(old.gst_added) : shop.gst_added;
    const result = calculateInvoice(lines, supplyState !== shop.state_code, { roundOff: input.round_off, gstAdded });
    if (result.totals.total !== input.expected_total) {
      throw new AppError(409, 'PRICE_CHANGED', 'A price has changed. Check the new total, then generate again.');
    }

    await stock.take(lines, old?.lines ?? [], session);
    const now = new Date();
    const isPaid = sumPayments(input.payments) === result.totals.total;
    const invoice = await invoices.insert({
      request_id: input.request_id,
      ...(await (isPaid ? issueInvoice(shop.invoice_prefix, now, session) : waitForPayment(session))),
      invoice_prefix: shop.invoice_prefix, rounded: input.round_off, gst_added: gstAdded,
      payments: input.payments.map((payment) => toPayment(payment, user, now)),
      shop: { name: shop.name, address: shop.address, phone: shop.phone, website: shop.website, email: shop.email, gstin: shop.gstin,
        state_code: shop.state_code, logo_key: shop.logo_key, signature_key: shop.signature_key },
      customer: input.customer, supply_state_code: supplyState, ...result,
      created_by: user.id, created_by_name: user.name, created_at: now,
      ...(old && { replaces_id: old._id, replaces_no: billName(old) }),
    }, session);
    if (old) {
      await invoices.cancel(old._id, { cancel_reason: `Replaced by ${billName(invoice)}`, replaced_by_id: invoice._id,
        cancelled_by: user.id, cancelled_by_name: user.name, cancelled_at: now }, session);
    }
    return invoice;
  });

  return {
    list: (query) => invoices.list(query),

    async get(id) {
      const invoice = await invoices.findById(id);
      if (!invoice) throw new AppError(404, 'NOT_FOUND', 'This invoice was not found.');
      return invoice;
    },

    create: async (input, user) => withCustomer(await createBill(input, user), input.follow_up, user),

    // The last payment turns the sale into an invoice.
    addPayment: (id, input, user) => runInTransaction(async (session) => {
      const sale = await invoices.findById(id, session);
      if (!sale) throw new AppError(404, 'NOT_FOUND', 'This sale was not found.');
      if (sale.payments?.some((payment) => payment.id === input.id)) return sale;
      if (sale.status === 'cancelled') throw alreadyCancelled(sale);
      if (sale.status === 'active') throw new AppError(409, 'ALREADY_PAID', `${sale.invoice_no} is already fully paid.`);
      const balance = sale.totals.total - sumPayments(sale.payments);
      if (input.amount > balance) {
        const message = `Only ${formatRupees(balance)} is still to be paid`;
        throw new AppError(422, 'VALIDATION_FAILED', message, [{ field: 'amount', message }]);
      }
      const now = new Date();
      const issued = input.amount === balance ? await issueInvoice(sale.invoice_prefix, now, session, isWithGst(sale)) : null;
      const saved = await invoices.addPayment(id, toPayment(input, user, now), issued, session);
      logger.info({ event: 'payment_added', bill: billName(saved), amount: input.amount, user_id: String(user.id) }, 'Payment added');
      return saved;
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
      logger.info({ event: 'invoice_customer_changed', bill: billName(invoice), user_id: String(user.id) }, 'Invoice customer changed');
      return withCustomer(invoice, undefined, user);
    },

    async cancel(id, reason, user) {
      const invoice = await runInTransaction(async (session) => {
        const cancelled = await invoices.cancel(id, { cancel_reason: reason, cancelled_by: user.id,
          cancelled_by_name: user.name, cancelled_at: new Date() }, session);
        if (cancelled) await stock.giveBack(cancelled.lines, session);
        return cancelled;
      });
      if (!invoice) throw alreadyCancelled(await this.get(id));
      logger.info({ event: 'invoice_cancelled', bill: billName(invoice), user_id: String(user.id) }, 'Invoice cancelled');
      return invoice;
    },
  };
}
