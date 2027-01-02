import { ObjectId } from 'mongodb';
import { withDashes } from '#shared';
import { escapeRegex } from '../utils/escapeRegex.js';

function buildFilter({ search, status, stockLimit }) {
  // Deleted sarees stay here for their old bills, but no list shows them.
  const filter = { deleted: null };
  if (stockLimit !== undefined) filter.stock = { $lte: stockLimit };
  if (status !== 'all') filter.active = status === 'active';
  if (search) {
    const pattern = { $regex: escapeRegex(search), $options: 'i' };
    filter.$or = [{ name: pattern }, { sku: pattern }, { barcode: { ...pattern, $regex: escapeRegex(withDashes(search)) } }, { old_barcode: pattern }, { colour: pattern }, { region: pattern }];
  }
  return filter;
}

export function sareeRepository(db) {
  const collection = db.collection('sarees');
  const update = (id, change) => collection.findOneAndUpdate({ _id: new ObjectId(id), deleted: null },
    { $set: { ...change, updated_at: new Date() } }, { returnDocument: 'after' });

  return {
    async list(query) {
      const filter = buildFilter(query);
      const [rows, total] = await Promise.all([
        collection.find(filter).sort({ ...(query.stockLimit !== undefined && { stock: 1 }), created_at: -1, _id: -1 })
          .skip((query.page - 1) * query.limit).limit(query.limit).toArray(),
        collection.countDocuments(filter),
      ]);
      return { rows, total };
    },
    findById: (id, session) => collection.findOne({ _id: new ObjectId(id) }, { session }),
    // Stickers printed with an older barcode still work.
    findByBarcode: (barcode, session) => collection.findOne({ $or: [{ barcode }, { old_barcode: barcode }] }, { session }),
    replaceSlashes: () => collection.updateMany({ barcode: /\// },
      [{ $set: { barcode: { $replaceAll: { input: '$barcode', find: '/', replacement: '-' } } } }]),
    // Capital and small letters are the same here.
    findByNames: (names) => collection.find({ name: { $in: names }, active: true }).collation({ locale: 'en', strength: 2 }).sort({ created_at: -1 }).toArray(),
    fabricsOfHsn: (codes) => collection.find({ hsn: { $in: codes }, fabric: { $type: 'string' } })
      .project({ name: 1, hsn: 1, fabric: 1 }).sort({ created_at: -1 }).limit(1000).toArray(),
    findCountedByName: (name, session) => collection.findOne({ name, deleted: null, stock: { $type: 'number' } }, { session, collation: { locale: 'en', strength: 2 } }),
    findByCode: (code, session) => collection.findOne({ deleted: null, $or: [{ barcode: withDashes(code) }, { old_barcode: code }, { sku: code }] }, { session }),
    setPrices: (id, prices, session) => collection.updateOne({ _id: new ObjectId(id) }, { $set: prices }, { session }),
    findWithoutMrp: () => collection.find({ mrp: null, deleted: null }).project({ price: 1, purchase_price: 1 }).toArray(),
    // Checks the price and the empty MRP again, in case somebody changed the saree in the meantime.
    async setMissingMrp(found) {
      const result = await collection.bulkWrite(found.map(({ _id, price, mrp }) => ({
        updateOne: { filter: { _id, price, mrp: null }, update: { $set: { mrp, mrp_auto: true, updated_at: new Date() } } } })));
      return result.modifiedCount;
    },
    // Its design code becomes free for another saree. Its barcode is never used again.
    markDeleted: ({ _id, active, sku, import_ref: ref }, session) => collection.updateOne({ _id },
      { $set: { active: false, sku: null, deleted: { at: new Date(), active, sku: sku ?? null, ...(ref && { import_ref: ref }) } }, $unset: { import_ref: '' } }, { session }),
    async restore(id, session) {
      const { deleted: { active, sku, import_ref: ref } } = await collection.findOne({ _id: new ObjectId(id) }, { session });
      await collection.updateOne({ _id: new ObjectId(id) }, { $set: { active, sku, ...(ref && { import_ref: ref }) }, $unset: { deleted: '' } }, { session });
    },
    findWithOldBarcode: () => collection.find({ barcode: /^\d{10}$/, fabric: { $type: 'string' } }).sort({ created_at: 1 }).toArray(),
    replaceBarcode: (saree, barcode, session) => collection.findOneAndUpdate({ _id: saree._id, barcode: saree.barcode },
      { $set: { barcode, old_barcode: saree.barcode } }, { returnDocument: 'after', session }),
    // Gives null when the stock would go below zero.
    changeStock: (id, change, session) => {
      const stock = { $add: [{ $ifNull: ['$stock', 0] }, change] };
      return collection.findOneAndUpdate({ _id: new ObjectId(id), $expr: { $gte: [stock, 0] } },
        [{ $set: { stock, updated_at: '$$NOW' } }], { returnDocument: 'after', session });
    },
    findByImportRef: (ref) => collection.findOne({ import_ref: ref }),
    async insert(saree, session) {
      await collection.insertOne(saree, { session });
      return saree;
    },
    update,
  };
}
