import { createApp } from './app.js';
import { connectDatabase, prepareDatabase } from './config/database.js';
import { readConfig } from './config/env.js';
import { createContainer } from './container.js';
import { createLogger } from './utils/logger.js';

async function start() {
  const config = readConfig();
  const logger = createLogger(config.env);
  const { client, db, hasTransactions } = await connectDatabase(config);
  if (config.env === 'production' && !hasTransactions) {
    throw new Error('The live system needs MongoDB as a replica set, for example MongoDB Atlas. See the README.');
  }
  await prepareDatabase(db);

  const container = createContainer({ client, db, hasTransactions, config, logger });
  await container.renewOldBarcodes();
  await container.addOldCustomers();
  await container.keepPictures();
  const app = createApp({ config, logger, container });
  const server = app.listen(config.port, (error) => {
    if (error) throw error;
    logger.info(`Server is running on port ${config.port}`);
    container.connectWhatsapp();
  });

  const stop = () => {
    server.close(async () => {
      await client.close();
      process.exit(0);
    });
    server.closeAllConnections();
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

start().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
