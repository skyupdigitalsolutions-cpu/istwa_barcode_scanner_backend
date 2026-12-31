import multer from 'multer';
import { AppError } from '../utils/AppError.js';

const MB = 1024 * 1024;

function uploadFile({ field, megabytes, message }) {
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: megabytes * MB, files: 1, fields: 0 } }).single(field);
  return (req, res, next) => upload(req, res, (error) => {
    if (error || !req.file) return next(new AppError(422, 'VALIDATION_FAILED', message, [{ field, message }]));
    return next();
  });
}

export const uploadPhoto = uploadFile({ field: 'photo', megabytes: 5, message: 'Use a JPG, PNG or WebP photo under 5 MB' });
export const uploadReceipt = uploadFile({ field: 'receipt', megabytes: 10, message: 'Use a photo or PDF under 10 MB' });
