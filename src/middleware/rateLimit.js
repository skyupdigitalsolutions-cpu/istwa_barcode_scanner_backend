import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { AppError } from '../utils/AppError.js';

const MINUTE = 60 * 1000;

const createLimit = (options) => rateLimit({
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: (req, res, next) => {
    next(new AppError(429, 'TOO_MANY_REQUESTS', 'Too many tries. Please wait and try again.'));
  },
  ...options,
});

const isImage = (req) => req.method === 'GET' && /^\/(barcodes|photos)\//.test(req.path);
const loginName = (req) => String(req.body?.login ?? '').trim().toLowerCase().slice(0, 100);

export const createLimits = () => ({
  // Printing many stickers loads one barcode image for each saree, so images have a higher limit.
  api: createLimit({ windowMs: MINUTE, limit: 300, skip: isImage }),
  images: createLimit({ windowMs: MINUTE, limit: 5000, skip: (req) => !isImage(req) }),
  password: createLimit({ windowMs: 15 * MINUTE, limit: 10,
    keyGenerator: (req) => String(req.user.id) }),
  // Wrong security codes: per phone, and all phones together.
  join: [
    createLimit({ windowMs: 15 * MINUTE, limit: 8, skipSuccessfulRequests: true }),
    createLimit({ windowMs: 15 * MINUTE, limit: 40, skipSuccessfulRequests: true, keyGenerator: () => 'all' }),
  ],
  // Each code costs money: per address, per login, and all together.
  forgot: [
    createLimit({ windowMs: 15 * MINUTE, limit: 10 }),
    createLimit({ windowMs: 60 * MINUTE, limit: 5, keyGenerator: loginName }),
    createLimit({ windowMs: 60 * MINUTE, limit: 60, keyGenerator: () => 'all' }),
  ],
  // Wrong codes: per address and per login. The server also allows only 5 tries for each code.
  reset: [
    createLimit({ windowMs: 15 * MINUTE, limit: 20, skipSuccessfulRequests: true }),
    createLimit({ windowMs: 60 * MINUTE, limit: 20, skipSuccessfulRequests: true, keyGenerator: loginName }),
  ],
  // Every receipt costs money at the AI service.
  receipt: createLimit({ windowMs: 60 * MINUTE, limit: 40, keyGenerator: (req) => String(req.user.id) }),
  // Every message costs money and reaches a customer.
  whatsapp: createLimit({ windowMs: 60 * MINUTE, limit: 100, keyGenerator: (req) => String(req.user.id) }),
  // MSG91 fetches the invoices of all customers from a few addresses. The secret in the link cannot be guessed.
  sharedInvoice: createLimit({ windowMs: 15 * MINUTE, limit: 300 }),
  // Wrong notebook codes: per person and notebook.
  notebook: createLimit({ windowMs: 15 * MINUTE, limit: 8, skipSuccessfulRequests: true,
    keyGenerator: (req) => `${req.user.id}|${req.params.id}` }),
  // Failed logins only: per account from one address, per address, and per account.
  login: [
    createLimit({ windowMs: 15 * MINUTE, limit: 5, skipSuccessfulRequests: true,
      keyGenerator: (req) => `${ipKeyGenerator(req.ip)}|${loginName(req)}` }),
    createLimit({ windowMs: 15 * MINUTE, limit: 20, skipSuccessfulRequests: true }),
    createLimit({ windowMs: 60 * MINUTE, limit: 30, skipSuccessfulRequests: true,
      keyGenerator: loginName }),
  ],
});
