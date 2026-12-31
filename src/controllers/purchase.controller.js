export function purchaseController({ purchaseService, receiptService }) {
  return {
    list: async (req, res) => res.json(await purchaseService.list(req.validQuery)),
    create: async (req, res) => res.status(201).json(await purchaseService.create(req.valid, req.user)),
    importMany: async (req, res) => res.json(await purchaseService.importMany(req.valid.rows, req.user)),
    readReceipt: async (req, res) => res.json(await receiptService.read(req.file.buffer)),
    receive: async (req, res) => res.status(201).json(await purchaseService.receive(req.valid, req.user)),
    remove: async (req, res) => {
      await purchaseService.remove(req.validParams.id, req.user);
      res.status(204).end();
    },
  };
}
