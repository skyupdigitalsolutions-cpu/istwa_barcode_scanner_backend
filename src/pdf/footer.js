import { amountInWords, closingLines, formatRupees, invoiceTotalRows, isWithGst, NOT_RECORDED, paymentLabel } from '#shared';
import { CONTACT, drawContact } from './contact.js';
import { band, BOTTOM, COLOURS, LEFT, RIGHT, TOP, write } from './page.js';

const CLOSING = 80;

function drawTotals(doc, invoice, start) {
  const rows = invoiceTotalRows({ lines: invoice.lines, totals: invoice.totals, gstAdded: invoice.gst_added, withGst: isWithGst(invoice),
    isInterState: invoice.supply_state_code !== invoice.shop.state_code });
  const paid = (invoice.payments ?? []).filter(({ method }) => method !== NOT_RECORDED);
  let left = start + 8;
  left += write(doc, amountInWords(invoice.totals.total), LEFT + 5, left, { width: 230, size: 11 }) + 8;
  for (const { method, amount } of paid) left += write(doc, `Paid by ${paymentLabel(method)}: ${formatRupees(amount)}`, LEFT + 5, left, { width: 250 });

  let y = start + 8;
  for (const [label, value] of rows) {
    write(doc, label, RIGHT - 290, y, { width: 180, align: 'right', font: 'bold', size: 11 });
    write(doc, formatRupees(value), RIGHT - 109, y, { width: 100, align: 'right' });
    y += 19;
  }
  y = Math.max(y, left) + 4;
  band(doc, y, 24);
  const total = { font: 'bold', size: 12, colour: COLOURS.white, align: 'right' };
  write(doc, 'TOTAL INVOICE VALUE', RIGHT - 290, y + 5, { ...total, width: 180 });
  write(doc, formatRupees(invoice.totals.total), RIGHT - 109, y + 5, { ...total, width: 100 });
  return y + 24;
}

function drawClosing(doc, invoice, start) {
  const [thanks, note] = closingLines(invoice);
  const height = write(doc, thanks, LEFT, start + 24, { align: 'center', font: 'bold', size: 11, colour: COLOURS.brand });
  write(doc, note, LEFT, start + 24 + height + 3, { align: 'center' });
}

export function drawFooter(doc, invoice, contact, start) {
  const rows = 7 * 19 + 40 + (invoice.payments?.length ?? 0) * 14;
  let y = start;
  // Totals, closing lines and contact stay together on one page.
  if (y + rows + CLOSING + CONTACT + 10 > BOTTOM) {
    doc.addPage();
    y = TOP;
  }
  y = drawTotals(doc, invoice, y);
  drawClosing(doc, invoice, y);
  drawContact(doc, contact);
}
