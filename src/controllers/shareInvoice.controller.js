const sendFile = (res, { name, data }, kind) => res.set({
  'Content-Type': 'application/pdf', 'Content-Disposition': `${kind}; filename="${name}"`,
  'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow',
}).send(data);

export function shareInvoiceController({ shareInvoice }) {
  return {
    download: async (req, res) => sendFile(res, await shareInvoice.file(req.validParams.id), 'attachment'),
    link: async (req, res) => res.json(await shareInvoice.link(req.validParams.id)),
    whatsapp: async (req, res) => res.json(await shareInvoice.sendByWhatsapp(req.validParams.id, req.valid.phone, req.user)),
    // For the customer, without a login.
    open: async (req, res) => sendFile(res, await shareInvoice.sharedFile(String(req.params.secret)), 'inline'),
  };
}
