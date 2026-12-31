import sharp from 'sharp';

const WIDTH = 1200;
// How much darker than the paper a point must be: below START it is paper, above START + RANGE it is ink.
const START = 28;
const RANGE = 45;

// Dust and small marks are not part of the signature.
function removeSpecks(alpha, width, smallest) {
  const seen = new Uint8Array(alpha.length);
  for (let start = 0; start < alpha.length; start += 1) {
    if (seen[start] || alpha[start] === 0) continue;
    const spot = [start];
    seen[start] = 1;
    for (let i = 0; i < spot.length; i += 1) {
      const at = spot[i];
      const x = at % width;
      for (const next of [x > 0 ? at - 1 : -1, x < width - 1 ? at + 1 : -1, at - width, at + width]) {
        if (next >= 0 && next < alpha.length && !seen[next] && alpha[next] > 0) {
          seen[next] = 1;
          spot.push(next);
        }
      }
    }
    if (spot.length < smallest) for (const at of spot) alpha[at] = 0;
  }
}

// Turns a photo of a signature on paper into the ink alone, on a transparent background.
export async function cleanSignature(buffer) {
  const photo = await sharp(buffer, { limitInputPixels: 40_000_000 }).rotate().flatten({ background: '#fff' })
    .resize(WIDTH, WIDTH, { fit: 'inside', withoutEnlargement: true }).toColourspace('srgb').png().toBuffer();
  const { data, info: { width, height, channels } } = await sharp(photo).raw().toBuffer({ resolveWithObject: true });
  const raw = (image) => image.greyscale().raw().toBuffer();
  const [grey, paper] = await Promise.all([raw(sharp(photo)), raw(sharp(photo).blur(60))]);

  const alpha = Uint8Array.from(grey, (value, i) => Math.max(0, Math.min(255, ((paper[i] - value - START) * 255) / RANGE)));
  removeSpecks(alpha, width, (width * height) / 10000);
  if (!alpha.some(Boolean)) throw new Error('No signature found');

  const ink = Buffer.alloc(width * height * 4);
  for (let i = 0; i < alpha.length; i += 1) {
    for (let c = 0; c < 3; c += 1) ink[i * 4 + c] = data[i * channels + Math.min(c, channels - 1)];
    ink[i * 4 + 3] = alpha[i];
  }
  const image = await sharp(ink, { raw: { width, height, channels: 4 } }).png().toBuffer();
  return sharp(image).trim({ background: { r: 0, g: 0, b: 0, alpha: 0 }, threshold: 1 }).webp({ quality: 90 }).toBuffer();
}
