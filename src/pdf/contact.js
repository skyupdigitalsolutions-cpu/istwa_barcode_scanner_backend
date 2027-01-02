import { BOTTOM, COLOURS, LEFT, rule, setFont, WIDTH, write } from './page.js';

export const CONTACT = 30;
const ICON = 12;
const SPACE = 5;
// The Lucide icons of the website (24 x 24), drawn as lines.
const ICONS = {
  phone: ['M13.832 16.568a1 1 0 0 0 1.213-.303l.355-.465A2 2 0 0 1 17 15h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2A18 18 0 0 1 2 4a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v3a2 2 0 0 1-.8 1.6l-.468.351a1 1 0 0 0-.292 1.233 14 14 0 0 0 6.392 6.384'],
  email: ['m22 7-8.991 5.727a2 2 0 0 1-2.009 0L2 7', 'M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z'],
  website: ['M2 12a10 10 0 1 0 20 0a10 10 0 1 0-20 0', 'M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20', 'M2 12h20'],
};

function drawIcon(doc, name, x, y) {
  doc.save().translate(x, y).scale(ICON / 24).lineWidth(2).lineCap('round').lineJoin('round');
  for (const path of ICONS[name]) doc.path(path).stroke(COLOURS.brand);
  doc.restore();
}

// Under a line at the bottom of the page: each icon with its number or address, with the same space around all of them.
export function drawContact(doc, shop) {
  const items = Object.keys(ICONS).filter((name) => shop[name]).map((name) => [name, shop[name]]);
  rule(doc, BOTTOM - CONTACT);
  if (items.length === 0) return;
  const y = BOTTOM - CONTACT + 2;
  const widthOf = (text, size) => setFont(doc, 'normal', size, text).widthOfString(text) + 1;
  const roomFor = (size) => WIDTH - items.reduce((sum, [, value]) => sum + ICON + SPACE + widthOf(value, size), 0);
  // Long addresses are written smaller, so that all of them fit in the line.
  const size = [10, 9, 8, 7, 6].find((one) => roomFor(one) >= items.length * 12) ?? 5;
  const gap = Math.max(0, roomFor(size)) / items.length;
  let x = LEFT + gap / 2;
  for (const [name, value] of items) {
    const width = widthOf(value, size);
    drawIcon(doc, name, x, y + (CONTACT - ICON) / 2);
    write(doc, value, x + ICON + SPACE, y + CONTACT / 2 - size * 0.6, { width, size, colour: COLOURS.brand, lineBreak: false });
    x += ICON + SPACE + width + gap;
  }
}
