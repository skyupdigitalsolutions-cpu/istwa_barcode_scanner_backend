import { ObjectId } from 'mongodb';
import { escapeRegex } from '../utils/escapeRegex.js';

function buildFilter({ search, status }) {
  const filter = {};
  if (status !== 'all') filter.active = status === 'active';
  if (search) {
    const pattern = { $regex: escapeRegex(search), $options: 'i' };
    filter.$or = [{ name: pattern }, { sku: pattern }, { barcode: pattern }, { colour: pattern }];
  }
  return filter;
}

export function sareeRepository(db) {
  const collection = db.collection('sarees');
  const update = (id, change) => collection.findOneAndUpdate({ _id: new ObjectId(id) },
    { $set: { ...change, updated_at: new Date() } }, { returnDocument: 'after' });

  return {
    async list(query) {
      const filter = buildFilter(query);
      const [rows, total] = await Promise.all([
        collection.find(filter).sort({ created_at: -1, _id: -1 })
          .skip((query.page - 1) * query.limit).limit(query.limit).toArray(),
        collection.countDocuments(filter),
      ]);
      return { rows, total };
    },
    findById: (id) => collection.findOne({ _id: new ObjectId(id) }),
    findByBarcode: (barcode, session) => collection.findOne({ barcode }, { session }),
    findByImportRef: (ref) => collection.findOne({ import_ref: ref }),
    async insert(saree, session) {
      await collection.insertOne(saree, { session });
      return saree;
    },
    update,
  };
}
