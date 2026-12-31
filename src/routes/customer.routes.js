import { Router } from 'express';
import { customerQuerySchema, idParamsSchema, OWNER, savedCustomerSchema } from '#shared';
import { requireRole } from '../middleware/requireRole.js';
import { validateBody, validateParams, validateQuery } from '../middleware/validate.js';

export function customerRoutes({ controller, requireAuth }) {
  const router = Router();
  const id = validateParams(idParamsSchema);
  router.use(requireAuth);
  router.get('/', validateQuery(customerQuerySchema), controller.list);
  router.post('/', validateBody(savedCustomerSchema), controller.create);
  router.get('/:id', id, controller.get);
  router.put('/:id', id, validateBody(savedCustomerSchema), controller.update);
  router.delete('/:id', requireRole(OWNER), id, controller.remove);
  return router;
}
