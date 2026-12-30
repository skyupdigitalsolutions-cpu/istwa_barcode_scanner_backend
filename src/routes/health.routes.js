import { Router } from 'express';

export function healthRoutes(db) {
  const router = Router();
  router.get('/', async (req, res) => {
    const ok = await db.command({ ping: 1 }).then(() => true, () => false);
    res.status(ok ? 200 : 503).json({ status: ok ? 'ok' : 'database unavailable' });
  });
  return router;
}
