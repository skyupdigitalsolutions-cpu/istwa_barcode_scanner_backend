import { Router } from 'express';
import { OWNER, settingsSchema } from '#shared';
import { requireRole } from '../middleware/requireRole.js';
import { uploadPhoto } from '../middleware/uploadFile.js';
import { validateBody } from '../middleware/validate.js';

export function settingsRoutes({ controller, requireAuth }) {
  const router = Router();
  router.use(requireAuth);
  router.get('/', controller.get);
  router.put('/', requireRole(OWNER), validateBody(settingsSchema), controller.save);
  router.post('/logo', requireRole(OWNER), uploadPhoto, controller.setLogo);
  router.post('/signature', requireRole(OWNER), uploadPhoto, controller.setSignature);
  router.delete('/logo', requireRole(OWNER), controller.removeLogo);
  router.delete('/signature', requireRole(OWNER), controller.removeSignature);
  return router;
}
