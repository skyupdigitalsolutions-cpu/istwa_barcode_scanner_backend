import { Router } from 'express';
import { followUpDoneSchema, followUpQuerySchema, followUpSchema, idParamsSchema, newFollowUpSchema } from '#shared';
import { validateBody, validateParams, validateQuery } from '../middleware/validate.js';

export function followUpRoutes({ controller, requireAuth }) {
  const router = Router();
  const id = validateParams(idParamsSchema);
  router.use(requireAuth);
  router.get('/', validateQuery(followUpQuerySchema), controller.list);
  router.post('/', validateBody(newFollowUpSchema), controller.create);
  router.put('/:id', id, validateBody(followUpSchema), controller.change);
  router.patch('/:id/done', id, validateBody(followUpDoneSchema), controller.setDone);
  return router;
}
