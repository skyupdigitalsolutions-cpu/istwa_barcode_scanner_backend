import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { cleanSignature } from '../utils/cleanSignature.js';
import { AppError } from '../utils/AppError.js';

const ALLOWED = new Set(['jpeg', 'png', 'webp']);
const MESSAGE = 'Use a JPG, PNG or WebP photo under 5 MB';

async function readImage(buffer) {
  const image = sharp(buffer, { limitInputPixels: 40_000_000 });
  const { format } = await image.metadata();
  if (!ALLOWED.has(format)) throw new Error('Format not allowed');
  return image.rotate().resize(1200, 1200, { fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 80 }).toBuffer();
}

export function photoService({ photoDir, pictures }) {
  const wrong = (message) => new AppError(422, 'VALIDATION_FAILED', message, [{ field: 'photo', message }]);

  const newKey = () => `${randomUUID()}.webp`;

  async function store(image) {
    const key = newKey();
    await mkdir(photoDir, { recursive: true });
    await writeFile(path.join(photoDir, key), image);
    return key;
  }

  async function storeInDatabase(image) {
    const key = newKey();
    await pictures.insert(key, image);
    return key;
  }

  const read = (buffer) => readImage(buffer).catch(() => { throw wrong(MESSAGE); });

  return {
    async save(buffer) {
      return store(await read(buffer));
    },
    async saveLogo(buffer) {
      return storeInDatabase(await read(buffer));
    },
    // Only the ink is kept, without the paper.
    async saveSignature(buffer) {
      await read(buffer);
      return storeInDatabase(await cleanSignature(buffer).catch(() => { throw wrong('No signature was found. Use a clear photo of the signature on white paper.'); }));
    },
    async remove(key) {
      if (key) await rm(path.join(photoDir, key), { force: true });
    },
    read: async (key) => await pictures.find(key) ?? readFile(path.join(photoDir, path.basename(key))).catch(() => null),
    findInDatabase: (key) => pictures.find(key),
    // Logos from before were files. They are copied once, while the file is still there.
    async copyToDatabase(key) {
      if (!key || await pictures.has(key)) return;
      const file = await readFile(path.join(photoDir, path.basename(key))).catch(() => null);
      if (file) await pictures.insert(key, file);
    },
    folder: photoDir,
  };
}
