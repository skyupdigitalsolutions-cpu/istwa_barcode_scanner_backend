export function trashController({ trashService }) {
  return {
    list: async (req, res) => res.json(await trashService.list(req.validQuery)),
    restore: async (req, res) => res.json(await trashService.restore(req.validParams.id, req.user)),
    erase: async (req, res) => {
      await trashService.erase(req.validParams.id, req.user);
      res.status(204).end();
    },
  };
}
