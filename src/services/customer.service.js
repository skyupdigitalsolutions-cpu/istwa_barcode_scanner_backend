import { AppError } from '../utils/AppError.js';
import { emptyAsNull } from '../utils/emptyAsNull.js';
import { trashItem } from '../utils/trashItem.js';

const OPTIONAL = ['gstin', 'address', 'state_code'];
const BILLS = 50;
const phonesOf = (customer) => [customer.phone, ...(customer.old_phones ?? [])];
const notFound = () => new AppError(404, 'NOT_FOUND', 'This customer was not found.');

function addUp(customer, summaries) {
  const own = summaries.filter((summary) => phonesOf(customer).includes(summary._id));
  const sum = (key) => own.reduce((total, summary) => total + summary[key], 0);
  return { ...customer, bills: sum('bills'), total: sum('total'), pending: sum('pending'),
    last_at: own.map((summary) => summary.last_at).sort((a, b) => b - a)[0] ?? null };
}

export function customerService({ runInTransaction, customers, invoices, trash, logger }) {
  // The customer of a bill is saved by mobile number. Empty fields never remove details saved earlier.
  async function saveFromBill({ phone, ...details }, user) {
    const now = new Date();
    const given = Object.fromEntries(Object.entries(details).filter(([, value]) => value));
    const first = { ...(!given.name && { name: null }), created_by: user.id, created_at: now };
    const save = () => customers.saveByPhone(phone, { ...given, updated_at: now }, first);
    // Two first bills at the same moment: the second try finds the saved customer.
    return save().catch((error) => (error.code === 11000 ? save() : Promise.reject(error)));
  }

  return {
    saveFromBill,

    async list(query) {
      const { rows, total } = await customers.list(query);
      const summaries = rows.length > 0 ? await invoices.summaries(rows.flatMap(phonesOf)) : [];
      return { rows: rows.map((row) => addUp(row, summaries)), total };
    },

    async get(id) {
      const customer = await customers.findById(id);
      if (!customer) throw notFound();
      const phones = phonesOf(customer);
      const [summaries, bills] = await Promise.all([invoices.summaries(phones), invoices.listByPhones(phones, BILLS)]);
      return { ...addUp(customer, summaries), latest_bills: bills };
    },

    create(input, user) {
      const now = new Date();
      return customers.insert({ ...emptyAsNull(OPTIONAL, input), created_by: user.id, created_at: now, updated_at: now });
    },

    async update(id, input) {
      const before = await customers.findById(id);
      if (!before) throw notFound();
      const saved = await customers.update(id, { ...emptyAsNull(OPTIONAL, input), updated_at: new Date() }, before.phone !== input.phone && before.phone);
      if (!saved) throw notFound();
      return saved;
    },

    // Moves the customer and the follow-ups to the recycle bin. Bills stay as they are: they are tax records.
    remove: (id, user) => runInTransaction(async (session) => {
      const customer = await customers.findById(id, session);
      if (!customer) throw notFound();
      const { _id, name, phone } = customer;
      await trash.move(trashItem('customer', { name: name ?? phone, detail: phone }, user), [['customers', { _id }], ['follow_ups', { customer_id: _id }]], session);
      logger.info({ event: 'customer_removed', user_id: String(user.id) }, 'Customer moved to the recycle bin');
    }),

    // Runs once, when the list is still empty: brings in the customers of earlier bills.
    async addFromOldBills() {
      if (!await customers.isEmpty()) return;
      const found = await invoices.latestCustomers();
      if (found.length === 0) return;
      await customers.insertMany(found.map(({ customer, first_at: first, last_at: last }) =>
        ({ ...emptyAsNull(['name', ...OPTIONAL], customer), created_at: first, updated_at: last })));
      logger.info({ event: 'customers_added', count: found.length }, 'Customers of earlier bills added');
    },
  };
}
