import { Router } from 'express';
import { createNotebookSchema, deleteNotebookSchema, idParamsSchema, noteParamsSchema, noteSchema, openNotebookSchema } from '#shared';
import { validateBody, validateParams } from '../middleware/validate.js';

// The code is sent in the body of every request, never in the address, and it is never written to the log.
export function notebookRoutes({ controller, requireAuth, limits }) {
  const router = Router();
  const id = [validateParams(idParamsSchema), limits.notebook];
  const note = [validateParams(noteParamsSchema), limits.notebook];
  router.use(requireAuth);
  router.get('/', controller.list);
  router.post('/', validateBody(createNotebookSchema), controller.create);
  router.post('/:id/open', id, validateBody(openNotebookSchema), controller.open);
  router.post('/:id/delete', id, validateBody(deleteNotebookSchema), controller.remove);
  router.post('/:id/notes', id, validateBody(noteSchema), controller.addNote);
  router.put('/:id/notes/:noteId', note, validateBody(noteSchema), controller.changeNote);
  router.post('/:id/notes/:noteId/delete', note, validateBody(openNotebookSchema), controller.removeNote);
  return router;
}
