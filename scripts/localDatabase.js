import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { MongoClient } from 'mongodb';

// A separate port, so a MongoDB that is already running on 27017 is left alone.
const PORT = 27018;
const HOST = `127.0.0.1:${PORT}`;
export const LOCAL_ADDRESS = `mongodb://${HOST}/?replicaSet=rs0`;
export const isLocalDatabase = (address = '') => address.includes(HOST);

const DATA_FOLDER = fileURLToPath(new URL('../local-data', import.meta.url));
const NOT_FOUND = 'MongoDB was not found on this computer.\n'
  + 'Install "MongoDB Community Server" from mongodb.com, or use a MongoDB Atlas address.\n'
  + 'If it is installed in another place, add this line to .env: MONGOD_PATH=full path of mongod.exe';

const byVersion = (a, b) => b.localeCompare(a, undefined, { numeric: true });

export function findMongod(env = process.env, platform = process.platform) {
  const name = platform === 'win32' ? 'mongod.exe' : 'mongod';
  const choices = [env.MONGOD_PATH];
  const servers = path.join(env.ProgramFiles ?? 'C:\\Program Files', 'MongoDB', 'Server');
  if (platform === 'win32' && existsSync(servers)) {
    choices.push(...readdirSync(servers).sort(byVersion).map((version) => path.join(servers, version, 'bin', name)));
  }
  const folders = (env.PATH ?? env.Path ?? '').split(path.delimiter);
  choices.push(...folders.map((folder) => path.join(folder, name)), '/opt/homebrew/bin/mongod', '/usr/local/bin/mongod');
  return choices.find((file) => file && existsSync(file));
}

const isRunning = () => new Promise((resolve) => {
  const socket = net.connect(PORT, '127.0.0.1');
  socket.once('connect', () => { socket.destroy(); resolve(true); });
  socket.once('error', () => resolve(false));
});

async function withAdmin(work) {
  const client = new MongoClient(`mongodb://${HOST}/?directConnection=true`, { serverSelectionTimeoutMS: 5000 });
  try {
    return await work(client.db('admin'));
  } finally {
    await client.close();
  }
}

async function prepareReplicaSet() {
  await withAdmin(async (admin) => {
    await admin.command({ replSetInitiate: { _id: 'rs0', members: [{ _id: 0, host: HOST }] } }).catch((error) => {
      if (error.codeName !== 'AlreadyInitialized') throw error;
    });
    for (let i = 0; i < 60; i += 1) {
      if ((await admin.command({ hello: 1 })).isWritablePrimary) return;
      await wait(500);
    }
    throw new Error('The local database did not become ready. Please try again.');
  });
}

// Starts MongoDB for this project if needed. Returns a function that stops it again.
export async function startLocalDatabase() {
  if (await isRunning()) {
    await prepareReplicaSet();
    return async () => {};
  }
  const program = findMongod();
  if (!program) throw new Error(NOT_FOUND);
  mkdirSync(DATA_FOLDER, { recursive: true });
  console.log('Starting the local database...');
  const mongod = spawn(program, ['--dbpath', DATA_FOLDER, '--port', String(PORT), '--bind_ip', '127.0.0.1',
    '--replSet', 'rs0', '--logpath', path.join(DATA_FOLDER, 'mongod.log'), '--logappend'], { stdio: 'ignore', windowsHide: true });
  let ended = false;
  const finished = new Promise((resolve) => {
    mongod.once('exit', () => { ended = true; resolve(); });
    mongod.once('error', () => { ended = true; resolve(); });
  });
  while (!ended && !(await isRunning())) await wait(300);
  if (ended) throw new Error(`The local database could not start. See ${path.join(DATA_FOLDER, 'mongod.log')}`);
  await prepareReplicaSet();
  return async () => {
    if (!ended) await withAdmin((admin) => admin.command({ shutdown: 1, force: true })).catch(() => {});
    await finished;
  };
}
