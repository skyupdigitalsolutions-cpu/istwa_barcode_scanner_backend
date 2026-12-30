import { AppError } from '../utils/AppError.js';

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

export const requireSameOrigin = (isAllowedOrigin) => (req, res, next) => {
  if (SAFE.has(req.method) || isAllowedOrigin(req.get('origin'))) return next();
  throw new AppError(403, 'NOT_ALLOWED', 'This request came from another website');
};
