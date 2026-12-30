import { AppError } from '../utils/AppError.js';

const createValidator = (source, target, message) => (schema) => (req, res, next) => {
  const result = schema.safeParse(req[source]);
  if (!result.success) {
    const fields = result.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message }));
    throw new AppError(422, 'VALIDATION_FAILED', message, fields);
  }
  req[target] = result.data;
  next();
};

export const validateBody = createValidator('body', 'valid', 'Please correct the marked fields');
export const validateQuery = createValidator('query', 'validQuery', 'The search is not valid');
export const validateParams = createValidator('params', 'validParams', 'This record was not found');
