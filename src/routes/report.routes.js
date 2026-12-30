import { Router } from 'express';
import { OWNER, reportQuerySchema } from '#shared';
import { requireRole } from '../middleware/requireRole.js';
import { validateQuery } from '../middleware/validate.js';

export function reportRoutes({ controller, requireAuth }) {
  const router = Router();
  router.get('/', requireAuth, requireRole(OWNER), validateQuery(reportQuerySchema), controller.show);
  return router;
}
