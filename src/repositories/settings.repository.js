const ID = 'shop';

export function settingsRepository(db) {
  const collection = db.collection('settings');
  return {
    get: (session) => collection.findOne({ _id: ID }, { session }),
    save: (settings) => collection.findOneAndUpdate({ _id: ID },
      { $set: { ...settings, updated_at: new Date() } }, { upsert: true, returnDocument: 'after' }),
  };
}
