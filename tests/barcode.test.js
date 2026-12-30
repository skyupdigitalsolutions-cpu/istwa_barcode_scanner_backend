import { expect, test } from 'vitest';
import { barcodeService } from '../src/services/barcode.service.js';

test('Code 128 has exact bar widths and blank margins', () => {
  const svg = barcodeService().toSvg('1000000007', 'code128');
  expect(svg).toContain('viewBox="0 0 110 36"');
  const bars = [...svg.matchAll(/M(\d+) 0h(\d+)v36h-/g)].map(([, x, width]) => [Number(x), Number(width)]);
  expect(bars[0]).toEqual([10, 2]);
  expect(bars).toHaveLength(25);
  expect(bars.at(-1)[0] + bars.at(-1)[1]).toBe(100);
  expect(svg).not.toContain('crispEdges');
});

test('QR is an SVG square', () => {
  expect(barcodeService().toSvg('1000000007', 'qr')).toMatch(/viewBox="0 0 58 58"/);
});
