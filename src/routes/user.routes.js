import { Router } from 'express';
import { createUserSchema, idParamsSchema, OWNER, updateUserSchema } from '#shared';
import { requireRole } from '../middleware/requireRole.js';
import { validateBody, validateParams } from '../middleware/validate.js';

export function userRoutes({ controller, requireAuth }) {
  const router = Router();
  router.use(requireAuth, requireRole(OWNER));
  router.get('/', controller.list);
  router.post('/', validateBody(createUserSchema), controller.create);
  router.put('/:id', validateParams(idParamsSchema), validateBody(updateUserSchema), controller.update);
  return router;
}
