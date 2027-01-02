// One record for each login. MongoDB removes it after a day.
export function passwordResetRepository(db) {
  const collection = db.collection('password_resets');
  return {
    find: (userId) => collection.findOne({ _id: userId }),
    save: ({ _id, ...values }) => collection.replaceOne({ _id }, values, { upsert: true }),
    // Counts the try before the code is compared, so many tries at the same moment do not help.
    countTry: (userId, limit) => collection.findOneAndUpdate(
      { _id: userId, code_hash: { $type: 'string' }, expires_at: { $gt: new Date() }, tries: { $lt: limit } },
      { $inc: { tries: 1 } }, { returnDocument: 'after' }),
    // True only once, so a code cannot be used twice.
    use: async (userId, codeHash) => (await collection.updateOne({ _id: userId, code_hash: codeHash }, { $set: { code_hash: null } })).modifiedCount === 1,
  };
}
