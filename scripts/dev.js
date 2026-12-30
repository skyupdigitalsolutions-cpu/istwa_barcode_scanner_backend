import { spawn } from 'node:child_process';
import { readConfig } from '../src/config/env.js';
import { isLocalDatabase, startLocalDatabase } from './localDatabase.js';

async function run() {
  const { mongoUri } = readConfig();
  const stopDatabase = isLocalDatabase(mongoUri) ? await startLocalDatabase() : async () => {};
  const server = spawn(process.execPath, ['--watch', 'src/index.js'], { stdio: 'inherit' });

  // Ctrl+C reaches the server too. Wait for it, then stop the database cleanly.
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.kill(signal));
  server.on('exit', async () => {
    await stopDatabase();
    process.exit(0);
  });
}

run().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
