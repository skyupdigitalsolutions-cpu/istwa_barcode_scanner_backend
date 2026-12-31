import { ObjectId } from 'mongodb';
import { indianToday } from '#shared';

const SHOW = {
  due: () => ({ done: false, date: { $lte: indianToday() } }),
  open: () => ({ done: false }),
  done: () => ({ done: true }),
  all: () => ({}),
};

export function followUpRepository(db) {
  const collection = db.collection('follow_ups');
  const change = (id, values) => collection.findOneAndUpdate({ _id: new ObjectId(id) }, { $set: values }, { returnDocument: 'after' });
  return {
    async list({ show, customer, invoice, page, limit }) {
      const filter = { ...SHOW[show](), ...(customer && { customer_id: new ObjectId(customer) }), ...(invoice && { invoice_id: new ObjectId(invoice) }) };
      const [rows, total] = await Promise.all([
        collection.aggregate([
          { $match: filter },
          { $sort: show === 'done' ? { done_at: -1, _id: -1 } : { done: 1, date: 1, _id: 1 } },
          { $skip: (page - 1) * limit }, { $limit: limit },
          { $lookup: { from: 'customers', localField: 'customer_id', foreignField: '_id', as: 'customer', pipeline: [{ $project: { name: 1, phone: 1 } }] } },
          { $set: { customer: { $first: '$customer' } } },
        ]).toArray(),
        collection.countDocuments(filter),
      ]);
      return { rows, total };
    },
    // Saving the same one again changes nothing.
    async insertOnce(followUp) {
      await collection.updateOne({ ref: followUp.ref }, { $setOnInsert: followUp }, { upsert: true });
      return collection.findOne({ ref: followUp.ref });
    },
    change,
    removeOf: (customerId) => collection.deleteMany({ customer_id: new ObjectId(customerId) }),
  };
}
