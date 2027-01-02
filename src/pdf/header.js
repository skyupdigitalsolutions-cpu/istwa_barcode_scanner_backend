import { billName, documentTitle, stateName } from '#shared';
import { formatDay } from '../utils/formatDay.js';
import { COLOURS, LEFT, LOGO, RIGHT, rule, setFont, TOP, write } from './page.js';

// A bold label, and after it what was entered.
function writeLabelled(doc, label, value, y) {
  write(doc, label, LEFT + 5, y, { font: 'bold', size: 11 });
  const width = setFont(doc, 'bold', 11, label).widthOfString(label) + 4;
  return Math.max(14, write(doc, value, LEFT + 5 + width, y + 1, { width: 270 - width }) + 2);
}

function drawCustomer(doc, { name, address, state_code: state, phone, gstin }, start) {
  let y = start + write(doc, 'BILL TO', LEFT + 5, start, { font: 'bold', size: 11 }) + 3;
  const plain = [name || (!phone && 'Walk-in customer'), address, state && `${stateName(state)} (${state})`].filter(Boolean);
  for (const line of plain) y += write(doc, line, LEFT + 5, y, { width: 270 }) + 1;
  for (const [label, value] of [['Phone:', phone], ['GST No:', gstin]]) if (value) y += writeLabelled(doc, label, value, y);
  return y;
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
export function drawHeader(doc, invoice) {
  const { shop, customer } = invoice;
  doc.image(LOGO, LEFT, TOP, { fit: [295, 86] });
  const right = { width: 200, align: 'right', colour: COLOURS.brand };
  const strong = { ...right, font: 'bold', size: 10.5 };
  let height = write(doc, documentTitle(invoice).toUpperCase(), RIGHT - 200, TOP, { ...right, font: 'bold', size: 15 }) + 2;
  height += write(doc, shop.address, RIGHT - 200, TOP + height, right) + 3;
  height += write(doc, `GST No: ${shop.gstin}`, RIGHT - 200, TOP + height, strong) + 1;
  height += write(doc, `State Code: ${shop.state_code}`, RIGHT - 200, TOP + height, strong);

  let y = TOP + Math.max(95, height + 8);
  rule(doc, y);

  y += 10;
  const left = drawCustomer(doc, customer, y);

  let facts = y;
  for (const [name, value] of billFacts(invoice)) {
    write(doc, name, RIGHT - 230, facts, { width: 110, align: 'right', font: 'bold', size: 11 });
    facts += Math.max(18, write(doc, value, RIGHT - 115, facts, { width: 110, align: 'right', font: 'bold', size: 11 }) + 4);
  }
  return Math.max(left, facts) + 14;
}
