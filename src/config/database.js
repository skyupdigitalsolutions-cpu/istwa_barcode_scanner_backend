import { MongoClient } from 'mongodb';
import { indexes, oldIndexes } from './indexes.js';
import { validators } from './validators.js';

const CONNECT_HELP = 'Could not connect to MongoDB.\n'
  + 'On this computer: check that MongoDB is installed and running (Windows: Services > MongoDB Server > Start).\n'
  + 'With MongoDB Atlas: check the address and password, and add your IP address under Network Access.';

export async function connectDatabase({ mongoUri, dbName }) {
  const client = new MongoClient(mongoUri, {
    ignoreUndefined: true,
    serverSelectionTimeoutMS: 10000,
  });
  await client.connect().catch((error) => {
    throw new Error(`${CONNECT_HELP}\nDetails: ${error.message}`, { cause: error });
  });
  const db = client.db(dbName);
  const hello = await db.admin().command({ hello: 1 });
  const hasTransactions = Boolean(hello.setName) || hello.msg === 'isdbgrid';
  return { client, db, hasTransactions };
}

// Safe to run many times.
export async function prepareDatabase(db) {
  const existing = new Set((await db.listCollections().toArray()).map((c) => c.name));
  for (const [name, validator] of Object.entries(validators)) {
    if (!existing.has(name)) await db.createCollection(name);
    await db.command({ collMod: name, validator: { $jsonSchema: validator },
      validationLevel: 'strict', validationAction: 'error' });
  }
  for (const [name, list] of Object.entries(indexes)) {
    await db.collection(name).createIndexes(list);
  }
  for (const [name, index] of oldIndexes) {
    if (await db.collection(name).indexExists(index)) await db.collection(name).dropIndex(index);
  }
}
