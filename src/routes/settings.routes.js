import { Router } from 'express';
import { OWNER, settingsSchema } from '#shared';
import { requireRole } from '../middleware/requireRole.js';
import { uploadPhoto } from '../middleware/uploadPhoto.js';
import { validateBody } from '../middleware/validate.js';

export function settingsRoutes({ controller, requireAuth }) {
  const router = Router();
  router.use(requireAuth);
  router.get('/', controller.get);
  router.put('/', requireRole(OWNER), validateBody(settingsSchema), controller.save);
  router.post('/logo', requireRole(OWNER), uploadPhoto, controller.setLogo);
  return router;
}
