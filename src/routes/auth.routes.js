import { Router } from 'express';
import { changePasswordSchema, forgotPasswordSchema, loginSchema, resetPasswordSchema } from '#shared';
import { validateBody } from '../middleware/validate.js';

export function authRoutes({ controller, requireAuth, limits }) {
  const router = Router();
  router.post('/login', limits.login, validateBody(loginSchema), controller.login);
  router.post('/forgot-password', limits.forgot, validateBody(forgotPasswordSchema), controller.forgotPassword);
  router.post('/reset-password', limits.reset, validateBody(resetPasswordSchema), controller.resetPassword);
  router.post('/logout', controller.logout);
  router.get('/me', requireAuth, controller.me);
  router.post('/password', requireAuth, limits.password, validateBody(changePasswordSchema),
    controller.changePassword);
  return router;
}
