import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { findMongod, isLocalDatabase, LOCAL_ADDRESS } from '../scripts/localDatabase.js';

test('finds the newest MongoDB installed on Windows', () => {
  const programs = mkdtempSync(path.join(os.tmpdir(), 'programs-'));
  for (const version of ['7.0', '10.0', '8.0']) {
    const folder = path.join(programs, 'MongoDB', 'Server', version, 'bin');
    mkdirSync(folder, { recursive: true });
    writeFileSync(path.join(folder, 'mongod.exe'), '');
  }
  expect(findMongod({ ProgramFiles: programs, PATH: '' }, 'win32')).toContain(path.join('10.0', 'bin', 'mongod.exe'));
});

test('only the built-in address is started automatically', () => {
  expect(isLocalDatabase(LOCAL_ADDRESS)).toBe(true);
  expect(isLocalDatabase('mongodb+srv://a:b@c.mongodb.net/')).toBe(false);
  expect(isLocalDatabase('mongodb://localhost:27017/istwa')).toBe(false);
});
