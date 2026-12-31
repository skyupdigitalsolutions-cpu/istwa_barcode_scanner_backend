import { billName } from '#shared';
import { AppError } from '../utils/AppError.js';

const notFound = () => new AppError(404, 'NOT_FOUND', 'This follow-up was not found.');

export function followUpService({ followUps, customers, customerService, invoices }) {
  const add = (ref, { date, note }, customer, invoice, user) => followUps.insertOnce({
    ref, customer_id: customer._id, date, note: note ?? null, done: false,
    ...(invoice && { invoice_id: invoice._id, bill: billName(invoice) }),
    created_by: user.id, created_by_name: user.name, created_at: new Date() });

  async function addToBill(ref, input, invoice, user) {
    if (!invoice.customer?.phone) {
      throw new AppError(409, 'PHONE_NEEDED', 'A follow-up needs the customer\'s mobile number. Add it with "Edit customer" first.');
    }
    return add(ref, input, await customerService.saveFromBill(invoice.customer, user), invoice, user);
  }

  async function changed(id, values) {
    const saved = await followUps.change(id, values);
    if (!saved) throw notFound();
    return saved;
  }

  return {
    list: (query) => followUps.list(query),

    async create({ id: ref, customer_id: customerId, invoice_id: invoiceId, ...input }, user) {
      if (invoiceId) {
        const invoice = await invoices.findById(invoiceId);
        if (!invoice) throw new AppError(404, 'NOT_FOUND', 'This invoice was not found.');
        return addToBill(ref, input, invoice, user);
      }
      const customer = await customers.findById(customerId);
      if (!customer) throw new AppError(404, 'NOT_FOUND', 'This customer was not found.');
      return add(ref, input, customer, null, user);
    },

    // After a bill is saved: keeps its customer and the follow-up that was entered with it.
    async saveWithBill(invoice, followUp, user) {
      if (!invoice.customer?.phone) return;
      if (followUp) await addToBill(invoice.request_id, followUp, invoice, user);
      else await customerService.saveFromBill(invoice.customer, user);
    },

    change: (id, { date, note }) => changed(id, { date, note: note ?? null }),
    setDone: (id, done, user) => changed(id, { done, done_at: done ? new Date() : null, done_by_name: done ? user.name : null }),
  };
}
