import { AppError } from '../utils/AppError.js';
import { duplicateError } from '../utils/duplicateError.js';

const BODY_ERRORS = {
  'entity.too.large': new AppError(413, 'TOO_LARGE', 'The request is too large'),
  'entity.parse.failed': new AppError(400, 'BAD_REQUEST', 'The request is not valid'),
};

const toAppError = (err) =>
  (err instanceof AppError ? err : BODY_ERRORS[err?.type] ?? duplicateError(err));

export function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);
  const known = toAppError(err);
  if (!known) req.log?.error({ err }, 'Unexpected error');
  const { status, code, message, fields } =
    known ?? new AppError(500, 'SERVER_ERROR', 'Something went wrong. Please try again.');
  return res.status(status).json({ code, message, fields, reference: req.id });
}

export function notFound() {
  throw new AppError(404, 'NOT_FOUND', 'This record was not found.');
}
