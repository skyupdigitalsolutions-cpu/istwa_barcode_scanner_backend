import { Router } from 'express';
import { idParamsSchema, importPurchasesSchema, OWNER, purchaseQuerySchema, purchaseSchema, receiveSchema } from '#shared';
import { requireRole } from '../middleware/requireRole.js';
import { uploadReceipt } from '../middleware/uploadFile.js';
import { validateBody, validateParams, validateQuery } from '../middleware/validate.js';

export function purchaseRoutes({ controller, requireAuth, limits }) {
  const router = Router();
  router.use(requireAuth);
  router.get('/', validateQuery(purchaseQuerySchema), controller.list);
  router.post('/', validateBody(purchaseSchema), controller.create);
  router.post('/import', validateBody(importPurchasesSchema), controller.importMany);
  router.post('/receipt', limits.receipt, uploadReceipt, controller.readReceipt);
  router.post('/receive', validateBody(receiveSchema), controller.receive);
  router.delete('/:id', requireRole(OWNER), validateParams(idParamsSchema), controller.remove);
  return router;
}
