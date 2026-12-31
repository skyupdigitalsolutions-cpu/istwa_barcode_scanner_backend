import { ObjectId } from 'mongodb';
import { escapeRegex } from '../utils/escapeRegex.js';

export function purchaseRepository(db) {
  const collection = db.collection('purchases');
  return {
    async list({ search, page, limit }) {
      const pattern = { $regex: escapeRegex(search), $options: 'i' };
      const filter = search ? { $or: ['name', 'barcode', 'supplier', 'invoice_no'].map((key) => ({ [key]: pattern })) } : {};
      const [rows, total] = await Promise.all([
        collection.find(filter).sort({ date: -1, created_at: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).toArray(),
        collection.countDocuments(filter),
      ]);
      return { rows, total };
    },
    findById: (id, session) => collection.findOne({ _id: new ObjectId(id) }, { session }),
    findByRef: (ref) => collection.findOne({ ref }),
    findByReceipt: (id, session) => collection.find({ receipt_id: id }, { session }).sort({ ref: 1 }).toArray(),
    findByInvoice: (supplier, invoiceNo, session) => collection.findOne({ supplier: supplier ?? null, invoice_no: invoiceNo },
      { session, collation: { locale: 'en', strength: 2 } }),
    async insert(purchase, session) {
      await collection.insertOne(purchase, { session });
      return purchase;
    },
    // The same supplier invoice came in again with another receipt scan.
    isEnteredAgain: async ({ receipt_id: receipt, supplier, invoice_no: invoiceNo }, session) => Boolean(receipt && invoiceNo
      && await collection.findOne({ supplier: supplier ?? null, invoice_no: invoiceNo, receipt_id: { $type: 'string', $ne: receipt } }, { session, collation: { locale: 'en', strength: 2 } })),
  };
}
