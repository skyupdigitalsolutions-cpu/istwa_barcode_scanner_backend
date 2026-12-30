import { connectDatabase, prepareDatabase } from '../src/config/database.js';
import { readConfig } from '../src/config/env.js';

const { client, db } = await connectDatabase(readConfig());
await prepareDatabase(db);
await client.close();
console.log('Indexes and database rules are ready.');
