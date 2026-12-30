import multer from 'multer';
import { AppError } from '../utils/AppError.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 0 },
}).single('photo');

const MESSAGE = 'Use a JPG, PNG or WebP photo under 5 MB';

export function uploadPhoto(req, res, next) {
  upload(req, res, (err) => {
    if (err || !req.file) {
      return next(new AppError(422, 'VALIDATION_FAILED', MESSAGE, [{ field: 'photo', message: MESSAGE }]));
    }
    return next();
  });
}
