import { ObjectId } from 'mongodb';

const PUBLIC = { projection: { password_hash: 0, token_version: 0 } };

export function userRepository(db) {
  const collection = db.collection('users');
  return {
    findActiveByLogin: (login) => collection.findOne({ login, active: true }),
    findActiveById: (id) => collection.findOne({ _id: new ObjectId(id), active: true }),
    findById: (id, session) => collection.findOne({ _id: new ObjectId(id) }, { session }),
    list: () => collection.find({}, PUBLIC).sort({ active: -1, name: 1 }).toArray(),
    countOtherOwners: (id, session) =>
      collection.countDocuments({ _id: { $ne: new ObjectId(id) }, role: 'owner', active: true }, { session }),
    async insert(user) {
      const { insertedId } = await collection.insertOne(user);
      return collection.findOne({ _id: insertedId }, PUBLIC);
    },
    update: (id, change, { endSessions = false, session } = {}) => collection.findOneAndUpdate(
      { _id: new ObjectId(id) },
      { $set: { ...change, updated_at: new Date() }, ...(endSessions && { $inc: { token_version: 1 } }) },
      { ...PUBLIC, session, returnDocument: 'after' }),
  };
}
