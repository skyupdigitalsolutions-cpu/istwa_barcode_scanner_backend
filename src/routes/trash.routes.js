import { Router } from 'express';
import { idParamsSchema, OWNER, trashQuerySchema } from '#shared';
import { requireRole } from '../middleware/requireRole.js';
import { validateParams, validateQuery } from '../middleware/validate.js';

export function trashRoutes({ controller, requireAuth }) {
  const router = Router();
  const id = validateParams(idParamsSchema);
  router.use(requireAuth, requireRole(OWNER));
  router.get('/', validateQuery(trashQuerySchema), controller.list);
  router.post('/:id/restore', id, controller.restore);
  router.delete('/:id', id, controller.erase);
  return router;
}
