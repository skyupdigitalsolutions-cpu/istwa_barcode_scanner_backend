import { Router } from 'express';
import { idParamsSchema, importPurchasesSchema, OWNER, purchaseQuerySchema, purchaseSchema } from '#shared';
import { requireRole } from '../middleware/requireRole.js';
import { validateBody, validateParams, validateQuery } from '../middleware/validate.js';

export function purchaseRoutes({ controller, requireAuth }) {
  const router = Router();
  router.use(requireAuth);
  router.get('/', validateQuery(purchaseQuerySchema), controller.list);
  router.post('/', validateBody(purchaseSchema), controller.create);
  router.post('/import', validateBody(importPurchasesSchema), controller.importMany);
  router.delete('/:id', requireRole(OWNER), validateParams(idParamsSchema), controller.remove);
  return router;
}
