import { Router } from 'express';
import { barcodeParamsSchema, barcodeQuerySchema } from '#shared';
import { validateParams, validateQuery } from '../middleware/validate.js';

export function barcodeRoutes({ controller, requireAuth }) {
  const router = Router();
  router.get('/:barcode', requireAuth, validateParams(barcodeParamsSchema),
    validateQuery(barcodeQuerySchema), controller.show);
  return router;
}
