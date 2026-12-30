import { createHash } from 'node:crypto';

// The same row always gives the same value, so importing a file twice does not add its rows twice.
export function rowRef(row, keys) {
  return createHash('sha256').update(JSON.stringify(keys.map((key) => row[key] ?? null)).toLowerCase()).digest('hex');
}
