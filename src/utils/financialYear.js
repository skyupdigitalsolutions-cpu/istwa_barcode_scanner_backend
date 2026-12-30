const parts = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata', year: 'numeric', month: 'numeric',
});

export function financialYear(date) {
  const get = (type) => Number(parts.formatToParts(date).find((p) => p.type === type).value);
  const start = get('month') >= 4 ? get('year') : get('year') - 1;
  return `${String(start).slice(-2)}-${String(start + 1).slice(-2)}`;
}
