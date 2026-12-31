import { formatRupees, lineTitle } from '#shared';
import { band, BOTTOM, COLOURS, LEFT, TOP, write } from './page.js';

const COLUMNS = [
  { heading: 'Sl.', x: 0, width: 36, align: 'center', value: (_line, index) => index + 1 },
  { heading: 'Description', x: 42, width: 196, align: 'left', value: titleWithRate },
  { heading: 'HSN Code', x: 242, width: 70, align: 'center', value: (line) => line.hsn ?? '–' },
  { heading: 'Qty', x: 314, width: 44, align: 'center', value: (line) => line.qty },
  { heading: 'Rate', x: 358, width: 78, align: 'right', value: (line) => formatRupees(line.price) },
  { heading: 'Amount', x: 438, width: 80, align: 'right', value: (line) => formatRupees(line.price * line.qty) },
];
const ROW = 26;
const EMPTY_ROWS = 6;

// Only a bill with two GST rates says which item has which rate.
function titleWithRate(line, _index, lines) {
  const isMixed = lines.some((other) => other.gst_bp !== line.gst_bp);
  return `${lineTitle(line)}${isMixed ? `, GST ${line.gst_bp / 100}%` : ''}`;
}

function drawHeadings(doc, y) {
  band(doc, y, ROW);
  for (const { heading, x, width, align } of COLUMNS) write(doc, heading, LEFT + x, y + 6, { width, align, font: 'bold', colour: COLOURS.white });
  return y + ROW;
}

// Returns where the totals start. A long bill continues on the next page, with the headings again.
export function drawItems(doc, lines, start) {
  let y = drawHeadings(doc, start);
  const count = Math.max(EMPTY_ROWS, lines.length);
  for (let index = 0; index < count; index += 1) {
    const line = lines[index];
    const title = line ? titleWithRate(line, index, lines) : '';
    const height = Math.max(ROW, doc.font('normal').fontSize(10).heightOfString(title, { width: COLUMNS[1].width }) + 12);
    if (y + height > BOTTOM) {
      doc.addPage();
      y = drawHeadings(doc, TOP);
    }
    if (index % 2 === 1) doc.save().opacity(0.8).rect(LEFT, y, 527, height).fill(COLOURS.row).restore();
    if (line) for (const { x, width, align, value } of COLUMNS) write(doc, value(line, index, lines), LEFT + x, y + 6, { width, align });
    y += height;
  }
  doc.moveTo(LEFT, y).lineTo(LEFT + 527, y).lineWidth(0.7).stroke(COLOURS.line);
  return y;
}
