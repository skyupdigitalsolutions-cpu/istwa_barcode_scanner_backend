import { ObjectId } from 'mongodb';

export function notebookRepository(db) {
  const notebooks = db.collection('notebooks');
  const entries = db.collection('note_entries');
  const own = (id, entryId) => ({ _id: new ObjectId(entryId), notebook_id: new ObjectId(id) });
  return {
    list: () => notebooks.find({}, { projection: { salt: 0, locked_key: 0 } }).sort({ created_at: -1 }).toArray(),
    findById: (id, session) => notebooks.findOne({ _id: new ObjectId(id) }, { session }),
    insert: (notebook) => notebooks.insertOne(notebook),
    entries: (id) => entries.find({ notebook_id: new ObjectId(id) }).toArray(),
    countEntries: (id) => entries.countDocuments({ notebook_id: new ObjectId(id) }),
    insertEntry: (entry) => entries.insertOne(entry),
    updateEntry: async (id, entryId, locked) => (await entries.updateOne(own(id, entryId), { $set: { locked } })).matchedCount === 1,
    hasEntry: async (id, entryId) => await entries.findOne(own(id, entryId), { projection: { _id: 1 } }) !== null,
  };
}
