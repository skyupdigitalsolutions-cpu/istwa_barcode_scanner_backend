import sharp from 'sharp';
import { z } from 'zod';
import { hsn, pastDay, RECEIPT_MAX_ROWS } from '#shared';
import { AppError } from '../utils/AppError.js';
import { guessFabric } from '../utils/guessFabric.js';
import { receiptReaders } from '../utils/receiptReaders.js';

const WAIT = 90 * 1000;
const MAX_SIDE = 2400;
const NO_CREDIT = /insufficient_quota|credit_balance|spend_limit|usage_limit|billing/;
const PHOTO_TYPES = new Set(['jpeg', 'png', 'webp']);

const problem = (status, code, message) => new AppError(status, code, message);
const notReadable = () => problem(422, 'RECEIPT_NOT_READ', 'This receipt could not be read. Take a straight, bright photo of the whole page and try again.');
const fileProblem = () => problem(422, 'VALIDATION_FAILED', 'Use a JPG, PNG or WebP photo, or a PDF without a password');

const answerSchema = z.object({
  supplier: z.string(), invoice_no: z.string(), date: z.string(), gst_percent: z.number(), total_pieces: z.number(), amount_before_gst: z.number(),
  rows: z.array(z.object({ name: z.string(), fabric: z.string(), hsn: z.string(), pieces: z.number(), price: z.number() })),
});

const short = (value, max) => value.trim().slice(0, max);
const toPaise = (rupees) => (rupees > 0 ? Math.round(rupees * 100) : null);
const validOrEmpty = (schema, value) => (schema.safeParse(value).success ? value : '');

async function toFile(buffer) {
  if (buffer.subarray(0, 5).toString('latin1') === '%PDF-') {
    return { type: 'application/pdf', data: buffer.toString('base64') };
  }
  try {
    const image = sharp(buffer, { limitInputPixels: 60_000_000 });
    if (!PHOTO_TYPES.has((await image.metadata()).format)) throw new Error('Format not allowed');
    const photo = await image.rotate().resize(MAX_SIDE, MAX_SIDE, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer();
    return { type: 'image/jpeg', data: photo.toString('base64') };
  } catch {
    throw fileProblem();
  }
}

// Two lines with the same design and price are one saree in our list.
function joinRows(rows) {
  const joined = new Map();
  for (const row of rows) {
    const key = JSON.stringify([row.name.toLowerCase(), row.price, row.hsn]);
    const before = joined.get(key);
    if (before && Number.isInteger(before.qty) && Number.isInteger(row.qty)) {
      joined.set(key, { ...before, qty: before.qty + row.qty, fabric: before.fabric || row.fabric, lines: before.lines + 1 });
    } else joined.set(before ? `${key}-${joined.size}` : key, { ...row, lines: 1 });
  }
  return [...joined.values()];
}

const toRow = ({ name, fabric, hsn: code, pieces, price }) => ({
  name: short(name, 100), fabric: short(fabric, 50), hsn: validOrEmpty(hsn, code.replace(/\D/g, '')),
  qty: Number.isInteger(pieces) && pieces > 0 ? pieces : null, price: toPaise(price),
});

// Reads a photo or PDF of a supplier's receipt. Nothing is saved here: the person checks it first.
export function receiptService({ provider = 'openai', apiKey, model, sarees, logger }) {
  const reader = receiptReaders[provider];

  async function ask(file) {
    let response;
    let body;
    try {
      response = await fetch(reader.url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...reader.headers(apiKey) },
        body: JSON.stringify(reader.body(model, file)),
        signal: AbortSignal.timeout(WAIT),
      });
      body = await response.json();
    } catch (error) {
      logger.warn({ provider, reason: error.name }, 'Receipt reading did not answer');
      throw problem(503, 'RECEIPT_SERVICE_BUSY', 'The receipt reader did not answer. Please try again in a minute.');
    }
    if (!response.ok) throw refused(response.status, body?.error);
    return reader.answer(body);
  }

  function refused(status, error) {
    // The message of the service can hold a part of the key, so it is not logged for a wrong key.
    const isKeyProblem = [401, 403].includes(status);
    logger.warn({ provider, model, status, type: error?.type, code: error?.code, ...(!isKeyProblem && { reason: error?.message }) }, 'Receipt reading failed');
    if (isKeyProblem) return problem(503, 'RECEIPT_KEY_WRONG', `The key of the receipt reader is not accepted. Please check ${reader.keyName} on the server.`);
    if (NO_CREDIT.test(`${error?.type} ${error?.code}`)) return problem(503, 'RECEIPT_NO_CREDIT', 'The account of the receipt reader has no credit left, or reached its spending limit. Please add credit there.');
    if (status === 404) return problem(503, 'RECEIPT_MODEL_WRONG', `The receipt reader does not know the model ${model}. Please check RECEIPT_MODEL on the server.`);
    if (status === 429 || status >= 500) return problem(503, 'RECEIPT_SERVICE_BUSY', 'The receipt reader is busy. Please try again in a minute.');
    return problem(503, 'RECEIPT_SERVICE_FAILED', 'The receipt reader refused the request. Please check its account and credit, or see the server log.');
  }

  function parse(text) {
    try {
      return answerSchema.parse(JSON.parse(text));
    } catch {
      throw notReadable();
    }
  }

  // A saree with the same name is probably the same design. Among several, the one with the same price is better.
  async function withSarees(rows) {
    const [known, earlier] = await Promise.all([sarees.findByNames(rows.map((row) => row.name)),
      sarees.fabricsOfHsn([...new Set(rows.map((row) => row.hsn).filter(Boolean))])]);
    return rows.map((row) => {
      const same = known.filter((saree) => saree.name.toLowerCase() === row.name.toLowerCase());
      return { ...row, ...guessFabric(row, earlier), saree: same.find((saree) => saree.purchase_price === row.price) ?? same[0] ?? null };
    });
  }

  return {
    async read(buffer) {
      if (!apiKey) throw problem(503, 'RECEIPT_NOT_SET_UP', 'Receipt scanning is not set up yet. Add OPENAI_API_KEY on the server.');
      const answer = parse(await ask(await toFile(buffer)));
      const rows = joinRows(answer.rows.map(toRow).filter((row) => row.name || row.qty)).slice(0, RECEIPT_MAX_ROWS);
      if (rows.length === 0) throw notReadable();
      return {
        supplier: short(answer.supplier, 100), invoice_no: short(answer.invoice_no, 50), date: validOrEmpty(pastDay, answer.date),
        gst_percent: answer.gst_percent > 0 && answer.gst_percent <= 100 ? answer.gst_percent : 0,
        total_pieces: answer.total_pieces > 0 ? answer.total_pieces : null, amount: toPaise(answer.amount_before_gst),
        rows: await withSarees(rows),
      };
    },
  };
}
