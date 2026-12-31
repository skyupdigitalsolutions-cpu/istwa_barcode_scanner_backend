import { ObjectId } from 'mongodb';
import { escapeRegex } from '../utils/escapeRegex.js';

// The recycle bin. "trash" has one entry for each deleted thing, and "trash_docs" keeps its records exactly as they were.
export function trashRepository(db) {
  const items = db.collection('trash');
  const docs = db.collection('trash_docs');
  const byId = (id) => ({ _id: new ObjectId(id) });

  const add = (item, session) => items.insertOne(item, { session });

  return {
    add,
    async list({ search, page, limit }) {
      const pattern = { $regex: escapeRegex(search), $options: 'i' };
      const filter = search ? { $or: [{ name: pattern }, { detail: pattern }] } : {};
      const [rows, total] = await Promise.all([
        items.find(filter).sort({ deleted_at: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).toArray(),
        items.countDocuments(filter),
      ]);
      return { rows, total };
    },
    findById: (id, session) => items.findOne(byId(id), { session }),

    // Moves records out of their collections. They are copied first, so nothing is lost if the server stops in between.
    async move(item, parts, session) {
      await add(item, session);
      for (const [from, filter] of parts) {
        const found = await db.collection(from).find(filter, { session }).toArray();
        if (found.length === 0) continue;
        await docs.insertMany(found.map((doc) => ({ item_id: item._id, from, doc })), { session });
        await db.collection(from).deleteMany({ _id: { $in: found.map(({ _id }) => _id) } }, { session });
      }
    },
    async putBack(item, session) {
      const kept = await docs.find({ item_id: item._id }, { session }).sort({ _id: 1 }).toArray();
      for (const from of new Set(kept.map((entry) => entry.from))) {
        await db.collection(from).insertMany(kept.filter((entry) => entry.from === from).map(({ doc }) => doc), { session });
      }
      return kept.map(({ doc }) => doc);
    },
    // Only after everything was put back.
    async remove(id, session) {
      await docs.deleteMany({ item_id: new ObjectId(id) }, { session });
      await items.deleteOne(byId(id), { session });
    },
  };
}
