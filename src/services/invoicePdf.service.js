import sharp from 'sharp';
import { billName, documentTitle } from '#shared';
import { drawFooter } from '../pdf/footer.js';
import { drawHeader } from '../pdf/header.js';
import { drawItems } from '../pdf/items.js';
import { createPage, LOGO, toBuffer, WIDE_LOGO } from '../pdf/page.js';

// Makes the A4 invoice as a PDF file, in the same design as the one on the screen.
export function invoicePdfService({ photos, settings, logger }) {
  // The first picture that still exists, as PNG because a PDF cannot hold WebP.
  async function picture(...keys) {
    for (const key of keys.filter(Boolean)) {
      try {
        const file = await photos.read(key);
        if (file) return await sharp(file).png().toBuffer();
      } catch (error) {
        logger.warn({ key, reason: error.message }, 'A picture could not be put into the invoice');
      }
    }
    return null;
  }

  return {
    fileName: (invoice) => `${billName(invoice).replaceAll('/', '-')}.pdf`,

    async create(invoice) {
      const current = await settings.get();
      const { shop } = invoice;
      const [logo, signature] = await Promise.all([
        picture(current.logo_key, shop.logo_key), picture(shop.signature_key, current.signature_key)]);
      const doc = createPage(`${documentTitle(invoice)} ${billName(invoice)}`, logo ?? LOGO);
      const contact = { phone: current.phone ?? shop.phone, website: current.website, email: current.email };
      drawFooter(doc, invoice, { signature, contact }, drawItems(doc, invoice.lines, drawHeader(doc, invoice, logo ?? WIDE_LOGO)));
      return toBuffer(doc);
    },
  };
}
