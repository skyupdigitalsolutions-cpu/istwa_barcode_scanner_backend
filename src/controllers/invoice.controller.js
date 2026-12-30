export function invoiceController({ invoiceService }) {
  return {
    list: async (req, res) => res.json(await invoiceService.list(req.validQuery)),
    get: async (req, res) => res.json(await invoiceService.get(req.validParams.id)),
    create: async (req, res) => res.status(201).json(await invoiceService.create(req.valid, req.user)),
    addPayment: async (req, res) =>
      res.json(await invoiceService.addPayment(req.validParams.id, req.valid, req.user)),
    changeCustomer: async (req, res) =>
      res.json(await invoiceService.changeCustomer(req.validParams.id, req.valid, req.user)),
    cancel: async (req, res) =>
      res.json(await invoiceService.cancel(req.validParams.id, req.valid.reason, req.user)),
  };
}
