import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';

const asset = (name) => fileURLToPath(new URL(`../assets/${name}`, import.meta.url));

export const LOGO = asset('logo.png');
export const WIDE_LOGO = asset('logo-wide.png');
export const LEFT = 34;
export const WIDTH = 527;
export const RIGHT = LEFT + WIDTH;
export const TOP = 34;
export const BOTTOM = 808;
export const COLOURS = { brand: '#640d19', row: '#fbf3f2', line: '#e7e5e4', text: '#000000', white: '#ffffff' };

export function createPage(title, watermark) {
  const doc = new PDFDocument({ size: 'A4', margin: 0, autoFirstPage: false, info: { Title: title } });
  doc.registerFont('normal', asset('NotoSans-Regular.ttf'));
  doc.registerFont('bold', asset('NotoSans-Bold.ttf'));
  // Very light, behind everything, on every page.
  doc.on('pageAdded', () => {
    doc.save().opacity(0.08).image(watermark, 147, 270, { fit: [300, 300], align: 'center', valign: 'center' }).restore();
  });
  doc.addPage();
  return doc;
}

// Writes one text and returns its height. The place on the page is always given.
export function write(doc, text, x, y, { width = WIDTH, size = 10, font = 'normal', colour = COLOURS.text, ...options } = {}) {
  doc.font(font).fontSize(size).fillColor(colour);
  const value = String(text);
  const height = doc.heightOfString(value, { width, ...options });
  doc.text(value, x, y, { width, ...options });
  return height;
}

export const band = (doc, y, height, colour = COLOURS.brand, x = LEFT, width = WIDTH) => doc.rect(x, y, width, height).fill(colour);

export function toBuffer(doc) {
  return new Promise((resolve, reject) => {
    const parts = [];
    doc.on('data', (part) => parts.push(part));
    doc.on('end', () => resolve(Buffer.concat(parts)));
    doc.on('error', reject);
    doc.end();
  });
}
