import { billName, documentTitle } from '#shared';
import { drawFooter } from '../pdf/footer.js';
import { drawHeader } from '../pdf/header.js';
import { drawItems } from '../pdf/items.js';
import { createPage, toBuffer } from '../pdf/page.js';

// Makes the A4 invoice as a PDF file, in the same design and with the same logo as the one on the screen.
export function invoicePdfService({ settings }) {
  return {
    fileName: (invoice) => `${billName(invoice).replaceAll('/', '-')}.pdf`,

    async create(invoice) {
      const current = await settings.get();
      const doc = createPage(`${documentTitle(invoice)} ${billName(invoice)}`);
      const contact = { phone: current.phone ?? invoice.shop.phone, website: current.website, email: current.email };
      drawFooter(doc, invoice, contact, drawItems(doc, invoice.lines, drawHeader(doc, invoice)));
      return toBuffer(doc);
    },
  };
}
