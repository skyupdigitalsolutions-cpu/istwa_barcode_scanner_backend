export function notebookController({ notebookService }) {
  return {
    list: async (req, res) => res.json(await notebookService.list()),
    create: async (req, res) => res.status(201).json(await notebookService.create(req.valid, req.user)),
    open: async (req, res) => res.json(await notebookService.open(req.validParams.id, req.valid.code)),
    addNote: async (req, res) => res.status(201).json(await notebookService.addNote(req.validParams.id, req.valid)),
    changeNote: async (req, res) =>
      res.json(await notebookService.changeNote(req.validParams.id, req.validParams.noteId, req.valid)),
    removeNote: async (req, res) => {
      await notebookService.removeNote(req.validParams.id, req.validParams.noteId, req.valid.code, req.user);
      res.status(204).end();
    },
    remove: async (req, res) => {
      await notebookService.remove(req.validParams.id, req.valid.code, req.user);
      res.status(204).end();
    },
  };
}
