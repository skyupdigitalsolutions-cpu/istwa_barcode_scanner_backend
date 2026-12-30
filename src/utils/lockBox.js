import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import argon2 from 'argon2';

const KEY_BYTES = 32;
const ARGON = { type: argon2.argon2id, memoryCost: 65536, timeCost: 3, parallelism: 1, hashLength: KEY_BYTES, raw: true };

export const newSalt = () => randomBytes(16);
export const newKey = () => randomBytes(KEY_BYTES);
// Slow on purpose, so that codes cannot be tried quickly.
export const keyFromCode = (code, salt) => argon2.hash(code, { ...ARGON, salt });

// AES-256-GCM. 'place' ties the locked text to its record, so it cannot be moved to another one.
export function lock(content, key, place) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv).setAAD(Buffer.from(place));
  const data = Buffer.concat([cipher.update(content), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64');
}

// Gives null when the key is wrong or the text was changed.
export function unlock(locked, key, place) {
  const all = Buffer.from(locked, 'base64');
  const decipher = createDecipheriv('aes-256-gcm', key, all.subarray(0, 12), { authTagLength: 16 })
    .setAAD(Buffer.from(place)).setAuthTag(all.subarray(12, 28));
  try {
    return Buffer.concat([decipher.update(all.subarray(28)), decipher.final()]);
  } catch {
    return null;
  }
}
