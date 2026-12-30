export function counterRepository(db) {
  const collection = db.collection('counters');
  return {
    async next(id, session) {
      const counter = await collection.findOneAndUpdate({ _id: id }, { $inc: { seq: 1 } },
        { session, upsert: true, returnDocument: 'after' });
      return counter.seq;
    },
  };
}
