import { Router } from 'express';
import { joinPhoneSchema, pairParamsSchema, pairPhoneSchema, phoneScanSchema } from '#shared';
import { validateBody, validateParams } from '../middleware/validate.js';

// Used by the computer, which is logged in.
export function scannerRoutes({ controller, requireAuth }) {
  const router = Router();
  const id = validateParams(pairParamsSchema);
  router.use(requireAuth);
  router.post('/', validateBody(pairPhoneSchema), controller.pair);
  router.get('/:id/events', id, controller.listen);
  router.delete('/:id', id, controller.disconnect);
  return router;
}

// Used by the phone. The security code gives it a key that can only send barcodes.
export function phoneRoutes({ controller, limits }) {
  const router = Router();
  router.post('/join', limits.join, validateBody(joinPhoneSchema), controller.join);
  router.post('/scan', validateBody(phoneScanSchema), controller.scan);
  return router;
}
