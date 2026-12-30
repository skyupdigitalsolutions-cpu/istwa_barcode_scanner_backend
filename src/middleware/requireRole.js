import { AppError } from '../utils/AppError.js';

export const requireRole = (role) => (req, res, next) => {
  if (req.user.role !== role) throw new AppError(403, 'NOT_ALLOWED', 'Only the owner can do this.');
  next();
};
