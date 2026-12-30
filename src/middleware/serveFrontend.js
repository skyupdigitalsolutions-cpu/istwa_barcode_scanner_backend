import path from 'node:path';
import express, { Router } from 'express';

// Serves the built website from the same address as the API.
export function serveFrontend(dir) {
  const router = Router();
  router.use('/assets', express.static(path.join(dir, 'assets'), { immutable: true, maxAge: '1y', fallthrough: false }));
  router.use(express.static(dir, { index: false }));
  router.get('/{*page}', (req, res) => {
    res.set('Cache-Control', 'no-cache').sendFile(path.join(dir, 'index.html'));
  });
  return router;
}
