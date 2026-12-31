export function sareeController({ sareeService }) {
  return {
    list: async (req, res) => res.json(await sareeService.list(req.validQuery)),
    get: async (req, res) => res.json(await sareeService.get(req.validParams.id)),
    scan: async (req, res) => res.json(await sareeService.findForSale(req.validParams.barcode)),
    create: async (req, res) => res.status(201).json(await sareeService.create(req.valid, req.user)),
    importMany: async (req, res) => res.json(await sareeService.importMany(req.valid.rows, req.user)),
    fillMrp: async (req, res) => res.json(await sareeService.fillMrp(req.user)),
    update: async (req, res) => res.json(await sareeService.update(req.validParams.id, req.valid)),
    setActive: async (req, res) =>
      res.json(await sareeService.setActive(req.validParams.id, req.valid.active)),
    remove: async (req, res) => {
      await sareeService.remove(req.validParams.id, req.user);
      res.status(204).end();
    },
    changeStock: async (req, res) =>
      res.json(await sareeService.changeStock(req.validParams.id, req.valid.change, req.user)),
    setPhoto: async (req, res) =>
      res.json(await sareeService.setPhoto(req.validParams.id, req.file.buffer)),
  };
}
