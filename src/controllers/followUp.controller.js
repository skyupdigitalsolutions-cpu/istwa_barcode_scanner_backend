export function followUpController({ followUpService }) {
  return {
    list: async (req, res) => res.json(await followUpService.list(req.validQuery)),
    create: async (req, res) => res.status(201).json(await followUpService.create(req.valid, req.user)),
    change: async (req, res) => res.json(await followUpService.change(req.validParams.id, req.valid)),
    setDone: async (req, res) => res.json(await followUpService.setDone(req.validParams.id, req.valid.done, req.user)),
  };
}
