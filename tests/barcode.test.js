import { expect, test } from 'vitest';
import { barcode, fabricCode } from '#shared';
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

test('the fabric gives the barcode letters', () => {
  expect(['Silk', 'Pure silk', 'COTTON', 'Banarasi', 'Net'].map(fabricCode)).toEqual(['SIL', 'SIL', 'COT', 'BAN', 'NET']);
  expect(['', null, 'Si', '123'].map(fabricCode)).toEqual([null, null, null, null]);
});

test('small letters and old numbers are accepted, other codes are not', () => {
  expect(barcode.parse(' ist/sil/001 ')).toBe('IST-SIL-001');
  expect(barcode.parse('IST-SIL-001')).toBe('IST-SIL-001');
  expect(barcode.parse('1000000001')).toBe('1000000001');
  for (const wrong of ['IST/SIL/01', 'ABC-SIL-001', 'IST/SI/001', '8901234567890']) expect(barcode.safeParse(wrong).success).toBe(false);
});

test('the bars of a new code fit the sticker width used by the website', () => {
  for (const code of ['IST-SIL-001', 'IST-COT-999', 'IST-SIL-1000']) {
    expect(barcodeService().toSvg(code, 'code128')).toContain('viewBox="0 0 176 36"');
  }
});
