import { randomUUID } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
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

export function photoService({ photoDir }) {
  return {
    async save(buffer) {
      const image = await readImage(buffer).catch(() => {
        throw new AppError(422, 'VALIDATION_FAILED', MESSAGE, [{ field: 'photo', message: MESSAGE }]);
      });
      const key = `${randomUUID()}.webp`;
      await mkdir(photoDir, { recursive: true });
      await writeFile(path.join(photoDir, key), image);
      return key;
    },
    async remove(key) {
      if (key) await rm(path.join(photoDir, key), { force: true });
    },
    folder: photoDir,
  };
}
