const MAX_LENGTH = 16; // GST rule 46

// IST/2026-27/001. When that would be too long for GST, the year gets shorter: IST/26-27/10000.
export function invoiceNumber(prefix, year, seq) {
  const count = String(seq).padStart(3, '0');
  const number = `${prefix}/20${year}/${count}`;
  return number.length <= MAX_LENGTH ? number : `${prefix}/${year}/${count}`;
}
