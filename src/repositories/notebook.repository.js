import { ObjectId } from 'mongodb';

export function notebookRepository(db) {
  const notebooks = db.collection('notebooks');
  const entries = db.collection('note_entries');
  const own = (id, entryId) => ({ _id: new ObjectId(entryId), notebook_id: new ObjectId(id) });
  return {
    list: () => notebooks.find({}, { projection: { salt: 0, locked_key: 0 } }).sort({ created_at: -1 }).toArray(),
    findById: (id) => notebooks.findOne({ _id: new ObjectId(id) }),
    insert: (notebook) => notebooks.insertOne(notebook),
    async remove(id) {
      await notebooks.deleteOne({ _id: new ObjectId(id) });
      await entries.deleteMany({ notebook_id: new ObjectId(id) });
    },
    entries: (id) => entries.find({ notebook_id: new ObjectId(id) }).toArray(),
    countEntries: (id) => entries.countDocuments({ notebook_id: new ObjectId(id) }),
    insertEntry: (entry) => entries.insertOne(entry),
    updateEntry: async (id, entryId, locked) => (await entries.updateOne(own(id, entryId), { $set: { locked } })).matchedCount === 1,
    removeEntry: (id, entryId) => entries.deleteOne(own(id, entryId)),
  };
}
