import { formatRupees, invoiceTotalRows, isWithGst, NOT_RECORDED, paymentLabel } from '#shared';
import { CONTACT, drawContact } from './contact.js';
import { band, BOTTOM, COLOURS, LEFT, RIGHT, TOP, write } from './page.js';

const SIGNATURE = 100;

function drawTotals(doc, invoice, start) {
  const rows = invoiceTotalRows({ lines: invoice.lines, totals: invoice.totals, gstAdded: invoice.gst_added, withGst: isWithGst(invoice),
    isInterState: invoice.supply_state_code !== invoice.shop.state_code });
  const paid = (invoice.payments ?? []).filter(({ method }) => method !== NOT_RECORDED);
  let left = start + 12;
  left += write(doc, `Thank you for shopping with ${invoice.shop.name}!`, LEFT + 5, left, { width: 250, font: 'bold', colour: COLOURS.brand }) + 5;
  for (const { method, amount } of paid) left += write(doc, `Paid by ${paymentLabel(method)}: ${formatRupees(amount)}`, LEFT + 5, left, { width: 250 });

  let y = start + 8;
  for (const [label, value] of rows) {
    write(doc, label, RIGHT - 290, y, { width: 180, align: 'right', font: 'bold' });
    write(doc, formatRupees(value), RIGHT - 109, y, { width: 100, align: 'right' });
    y += 19;
  }
  y = Math.max(y, left) + 4;
  band(doc, y, 24);
  const total = { font: 'bold', colour: COLOURS.white, align: 'right' };
  write(doc, 'TOTAL INVOICE VALUE', RIGHT - 290, y + 5, { ...total, width: 180 });
  write(doc, formatRupees(invoice.totals.total), RIGHT - 109, y + 5, { ...total, width: 100 });
  return y + 24;
}

function drawSignature(doc, invoice, signature, start) {
  const options = { width: 220, align: 'right', font: 'bold' };
  write(doc, `For ${invoice.shop.name}`, RIGHT - 220, start + 16, options);
  if (signature) doc.image(signature, RIGHT - 150, start + 34, { fit: [150, 48], align: 'right', valign: 'center' });
  write(doc, 'Authorized Signatory', RIGHT - 220, start + 85, options);
}

export function drawFooter(doc, invoice, { signature, contact }, start) {
  const rows = 7 * 19 + 40 + (invoice.payments?.length ?? 0) * 14;
  let y = start;
  // Totals, signature and contact stay together on one page.
  if (y + rows + SIGNATURE + CONTACT + 10 > BOTTOM) {
    doc.addPage();
    y = TOP;
  }
  y = drawTotals(doc, invoice, y);
  drawSignature(doc, invoice, signature, y);
  drawContact(doc, contact);
}
