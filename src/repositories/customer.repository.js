import { ObjectId } from 'mongodb';
import { escapeRegex } from '../utils/escapeRegex.js';

export function customerRepository(db) {
  const collection = db.collection('customers');
  const byId = (id) => ({ _id: new ObjectId(id) });
  return {
    async list({ search, page, limit }) {
      const pattern = { $regex: escapeRegex(search), $options: 'i' };
      const filter = search ? { $or: ['name', 'phone', 'gstin'].map((key) => ({ [key]: pattern })) } : {};
      const [rows, total] = await Promise.all([
        collection.find(filter).sort({ updated_at: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).toArray(),
        collection.countDocuments(filter),
      ]);
      return { rows, total };
    },
    isEmpty: async () => (await collection.findOne({}, { projection: { _id: 1 } })) === null,
    findById: (id) => collection.findOne(byId(id)),
    async insert(customer) {
      await collection.insertOne(customer);
      return customer;
    },
    insertMany: (customers) => collection.insertMany(customers, { ordered: false }),
    // A changed number stays in old_phones, so earlier bills are still found.
    update: (id, change, oldPhone) => collection.findOneAndUpdate(byId(id),
      { $set: change, ...(oldPhone && { $addToSet: { old_phones: oldPhone } }) }, { returnDocument: 'after' }),
    saveByPhone: (phone, change, first) => collection.findOneAndUpdate({ phone },
      { $set: change, $setOnInsert: first }, { upsert: true, returnDocument: 'after' }),
    remove: async (id) => (await collection.deleteOne(byId(id))).deletedCount === 1,
  };
}
