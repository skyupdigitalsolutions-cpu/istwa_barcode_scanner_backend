// The logo and the signature. In the database they survive a new deployment of the server.
export function pictureRepository(db) {
  const collection = db.collection('pictures');
  return {
    insert: (key, data) => collection.updateOne({ _id: key }, { $setOnInsert: { data, created_at: new Date() } }, { upsert: true }),
    async find(key) {
      const picture = await collection.findOne({ _id: key });
      return picture ? Buffer.from(picture.data.buffer) : null;
    },
    has: async (key) => (await collection.findOne({ _id: key }, { projection: { _id: 1 } })) !== null,
  };
}
