import { Router } from 'express';
import { barcodeParamsSchema, idParamsSchema, importSareesSchema, newSareeSchema, OWNER, sareeActiveSchema, sareeQuerySchema, sareeSchema, stockChangeSchema } from '#shared';
import { requireRole } from '../middleware/requireRole.js';
import { uploadPhoto } from '../middleware/uploadFile.js';
import { validateBody, validateParams, validateQuery } from '../middleware/validate.js';

export function sareeRoutes({ controller, requireAuth }) {
  const router = Router();
  const id = validateParams(idParamsSchema);
  router.use(requireAuth);
  router.get('/', validateQuery(sareeQuerySchema), controller.list);
  router.post('/', validateBody(newSareeSchema), controller.create);
  router.post('/import', validateBody(importSareesSchema), controller.importMany);
  router.post('/fill-mrp', controller.fillMrp);
  router.get('/barcode/:barcode', validateParams(barcodeParamsSchema), controller.scan);
  router.get('/:id', id, controller.get);
  router.put('/:id', id, validateBody(sareeSchema), controller.update);
  router.delete('/:id', requireRole(OWNER), id, controller.remove);
  router.patch('/:id/active', id, validateBody(sareeActiveSchema), controller.setActive);
  router.post('/:id/stock', id, validateBody(stockChangeSchema), controller.changeStock);
  router.post('/:id/photo', id, uploadPhoto, controller.setPhoto);
  return router;
}
