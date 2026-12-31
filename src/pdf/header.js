import { billName, documentTitle, stateName } from '#shared';
import { formatDay } from '../utils/formatDay.js';
import { band, COLOURS, LEFT, RIGHT, TOP, WIDTH, write } from './page.js';

function customerLines({ name, address, state_code: state, phone, gstin }) {
  if (!name && !phone) return ['Walk-in customer'];
  return [address, state && `${stateName(state)} (${state})`, phone && `Phone: ${phone}`, gstin && `GSTIN: ${gstin}`].filter(Boolean);
}

function billFacts(invoice) {
  return [
    ['Invoice No:', billName(invoice)],
    ['Invoice Date:', formatDay(invoice.issued_at ?? invoice.created_at)],
    ...(invoice.supply_state_code === invoice.shop.state_code ? [] : [['Place of supply:', `${stateName(invoice.supply_state_code)} (${invoice.supply_state_code})`]]),
    ...(invoice.replaces_no ? [['Replaces:', invoice.replaces_no]] : []),
  ];
}

// Shop, bill and customer. Returns where the items start.
export function drawHeader(doc, invoice, logo) {
  const { shop, customer } = invoice;
  doc.image(logo, LEFT, TOP, { fit: [212, 60] });
  const right = { width: 200, align: 'right', font: 'bold', colour: COLOURS.brand };
  let height = write(doc, documentTitle(invoice).toUpperCase(), RIGHT - 200, TOP, { ...right, size: 12 }) + 2;
  height += write(doc, shop.address, RIGHT - 200, TOP + height, right);

  let y = TOP + Math.max(66, height + 6);
  band(doc, y, 21);
  write(doc, `GST No: ${shop.gstin}`, LEFT + 5, y + 3, { width: WIDTH - 10, align: 'right', font: 'bold', colour: COLOURS.white });

  y += 29;
  let left = y + write(doc, 'BILL TO', LEFT + 5, y, { font: 'bold' }) + 3;
  if (customer.name) left += write(doc, customer.name, LEFT + 5, left, { width: 270, font: 'bold' });
  for (const line of customerLines(customer)) left += write(doc, line, LEFT + 5, left, { width: 270 });

  let facts = y;
  for (const [name, value] of billFacts(invoice)) {
    write(doc, name, RIGHT - 230, facts, { width: 110, align: 'right', font: 'bold' });
    facts += Math.max(18, write(doc, value, RIGHT - 115, facts, { width: 110, align: 'right' }) + 4);
  }
  return Math.max(left, facts) + 14;
}
