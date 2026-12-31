import { AppError } from './AppError.js';

const MESSAGES = {
  sku: 'This design code is already used',
  phone: 'This mobile number is already saved for another customer',
  login: 'This login is already used',
};

export function duplicateError(err) {
  if (err?.code !== 11000) return null;
  const field = Object.keys(err.keyPattern ?? {})[0];
  const message = MESSAGES[field] ?? 'This was already saved. Please refresh the page.';
  return new AppError(409, 'DUPLICATE', message, MESSAGES[field] ? [{ field, message }] : []);
}
