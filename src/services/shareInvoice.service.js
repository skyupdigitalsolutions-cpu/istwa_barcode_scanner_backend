import { randomBytes } from 'node:crypto';
import { formatRupees } from '#shared';
import { AppError } from '../utils/AppError.js';

// Gives an invoice to the customer: as a file, as a private link, or with WhatsApp.
export function shareInvoiceService({ invoices, invoicePdf, whatsapp, appOrigin, logger }) {
  async function find(id) {
    const invoice = await invoices.findById(id);
    if (!invoice) throw new AppError(404, 'NOT_FOUND', 'This invoice was not found.');
    if (invoice.status === 'cancelled') throw new AppError(409, 'ALREADY_CANCELLED', 'This invoice is cancelled, so it cannot be sent.');
    if (!invoice.invoice_no) throw new AppError(409, 'NOT_PAID', 'The invoice is ready after the full amount is paid.');
    return invoice;
  }

  const toFile = async (invoice) => ({ name: invoicePdf.fileName(invoice), data: await invoicePdf.create(invoice) });

  async function secretLink(invoice) {
    const secret = invoice.share_token ?? await invoices.setShareToken(String(invoice._id), randomBytes(24).toString('base64url'));
    return `${appOrigin}/api/shared-invoices/${secret}`;
  }

  return {
    file: async (id) => toFile(await find(id)),

    // Opens without a login, so the address holds a long secret that cannot be guessed.
    async link(id) {
      const invoice = await find(id);
      return { link: await secretLink(invoice), invoice_no: invoice.invoice_no, total: invoice.totals.total };
    },

    async sharedFile(secret) {
      const invoice = await invoices.findByShareToken(secret);
      if (!invoice || invoice.status === 'cancelled') throw new AppError(404, 'NOT_FOUND', 'This invoice is no longer available. Please ask the shop.');
      return toFile(invoice);
    },

    async sendByWhatsapp(id, phone, user) {
      const invoice = await find(id);
      const fileName = invoicePdf.fileName(invoice);
      // Meta gets the file itself, MSG91 a link that ends with the name of the file.
      const messageId = await whatsapp.sendPdf({ phone, fileName,
        getFile: () => invoicePdf.create(invoice), getLink: async () => `${await secretLink(invoice)}/${encodeURIComponent(fileName)}`,
        values: [invoice.customer.name ?? 'Customer', invoice.invoice_no, formatRupees(invoice.totals.total)] });
      logger.info({ event: 'invoice_sent', bill: invoice.invoice_no, user_id: String(user.id) }, 'Invoice sent by WhatsApp');
      return invoices.addMessage(id, { at: new Date(), by: user.id, by_name: user.name, phone, message_id: messageId });
    },
  };
}
