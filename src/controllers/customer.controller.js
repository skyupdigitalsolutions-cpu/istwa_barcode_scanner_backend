export function customerController({ customerService }) {
  return {
    list: async (req, res) => res.json(await customerService.list(req.validQuery)),
    get: async (req, res) => res.json(await customerService.get(req.validParams.id)),
    create: async (req, res) => res.status(201).json(await customerService.create(req.valid, req.user)),
    update: async (req, res) => res.json(await customerService.update(req.validParams.id, req.valid)),
    remove: async (req, res) => {
      await customerService.remove(req.validParams.id, req.user);
      res.status(204).end();
    },
  };
}
