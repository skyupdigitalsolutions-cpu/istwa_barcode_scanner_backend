import { ObjectId } from 'mongodb';
import { escapeRegex } from '../utils/escapeRegex.js';
import { endOfIndianDay, startOfIndianDay } from '../utils/indianDay.js';

function buildFilter({ search, status, from, to }) {
  const filter = {};
  if (status !== 'all') filter.status = status;
  if (from || to) {
    filter.created_at = {
      ...(from && { $gte: startOfIndianDay(from) }),
      ...(to && { $lte: endOfIndianDay(to) }),
    };
  }
  if (search) {
    const pattern = { $regex: escapeRegex(search), $options: 'i' };
    filter.$or = [{ invoice_no: pattern }, { sale_no: pattern }, { 'customer.name': pattern }, { 'customer.phone': pattern }];
  }
  return filter;
}

export function invoiceRepository(db) {
  const collection = db.collection('invoices');
  return {
    findByRequestId: (requestId, session) =>
      collection.findOne({ request_id: requestId }, { session }),
    findById: (id, session) => collection.findOne({ _id: new ObjectId(id) }, { session }),
    async insert(invoice, session) {
      await collection.insertOne(invoice, { session });
      return invoice;
    },
    async list(query) {
      const filter = buildFilter(query);
      const [rows, total] = await Promise.all([
        collection.find(filter, { projection: { lines: 0, shop: 0 } }).sort({ created_at: -1, _id: -1 })
          .skip((query.page - 1) * query.limit).limit(query.limit).toArray(),
        collection.countDocuments(filter),
      ]);
      return { rows, total };
    },
    // Keeps the earlier details, so every change can be checked later.
    changeCustomer: (id, customer, note) => collection.findOneAndUpdate(
      { _id: new ObjectId(id), status: { $ne: 'cancelled' } },
      { $set: { customer }, $push: { changes: note } }, { returnDocument: 'after' }),
    addPayment: (id, payment, change, session) => collection.findOneAndUpdate(
      { _id: new ObjectId(id), status: 'pending' },
      { $push: { payments: payment }, ...(change && { $set: change }) }, { returnDocument: 'after', session }),
    cancel: (id, change, session) => collection.findOneAndUpdate(
      { _id: new ObjectId(id), status: { $ne: 'cancelled' } },
      { $set: { status: 'cancelled', ...change } }, { returnDocument: 'after', session }),
  };
}
