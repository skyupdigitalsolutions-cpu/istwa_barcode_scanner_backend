import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';

const asset = (name) => fileURLToPath(new URL(`../assets/${name}`, import.meta.url));

// The full logo for the header, and only its emblem and wordmark for the background.
export const LOGO = asset('logo.png');
export const MARK = asset('mark.png');
export const LEFT = 34;
export const WIDTH = 527;
export const RIGHT = LEFT + WIDTH;
export const TOP = 34;
export const BOTTOM = 808;
export const COLOURS = { brand: '#7a1f2b', line: '#57534e', text: '#000000', white: '#ffffff' };

export function createPage(title, watermark) {
  const doc = new PDFDocument({ size: 'A4', margin: 0, autoFirstPage: false, info: { Title: title } });
  doc.registerFont('normal', asset('Lato-Regular.ttf'));
  doc.registerFont('bold', asset('Lato-Bold.ttf'));
  doc.registerFont('other', asset('NotoSans-Regular.ttf'));
  doc.registerFont('other-bold', asset('NotoSans-Bold.ttf'));
  // Very light, behind everything, on every page.
  doc.on('pageAdded', () => {
    doc.save().opacity(0.08).image(watermark, 147, 270, { fit: [300, 300], align: 'center', valign: 'center' }).restore();
  });
  doc.addPage();
  return doc;
}

// A name can have letters that Lato does not know, such as Hindi ones. Such a text uses Noto Sans.
export function setFont(doc, font, size, text) {
  doc.font(font).fontSize(size);
  const isKnown = [...text].every((letter) => /\s/.test(letter) || doc._font.font.hasGlyphForCodePoint(letter.codePointAt(0)));
  return isKnown ? doc : doc.font(font === 'bold' ? 'other-bold' : 'other');
}

// Writes one text and returns its height. The place on the page is always given.
export function write(doc, text, x, y, { width = WIDTH, size = 10, font = 'normal', colour = COLOURS.text, ...options } = {}) {
  const value = String(text);
  setFont(doc, font, size, value).fillColor(colour);
  const height = doc.heightOfString(value, { width, ...options });
  doc.text(value, x, y, { width, ...options });
  return height;
}

export const band = (doc, y, height, colour = COLOURS.brand, x = LEFT, width = WIDTH) => doc.rect(x, y, width, height).fill(colour);

// The simple line under the header and above the contact details.
export const rule = (doc, y) => band(doc, y, 1.5);

export function toBuffer(doc) {
  return new Promise((resolve, reject) => {
    const parts = [];
    doc.on('data', (part) => parts.push(part));
    doc.on('end', () => resolve(Buffer.concat(parts)));
    doc.on('error', reject);
    doc.end();
  });
}
