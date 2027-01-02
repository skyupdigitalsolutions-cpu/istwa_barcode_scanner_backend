const OWN_COLUMN = ['cash', 'upi'];
const DAY = 24 * 60 * 60 * 1000;
const shift = (day, days) => new Date(Date.parse(day) + days * DAY).toISOString().slice(0, 10);
// The same number of days, just before the chosen ones.
function previousRange({ from, to }) {
  const days = (Date.parse(to) - Date.parse(from)) / DAY + 1;
  return { from: shift(from, -days), to: shift(to, -days) };
}
const sum = (rows, key) => rows.reduce((total, row) => total + row[key], 0);
const plain = ([row], empty) => ({ ...(row ?? empty), _id: undefined });

export function reportService({ reports, settings }) {
  return {
    async create(range) {
      const { low_stock_limit: limit } = await settings.get();
      const [sales, collections, topSarees, fabrics, pending, purchases, otherPurchases, stock, earlier] = await Promise.all([
        reports.salesByDay(range), reports.collectionsByDay(range), reports.bySaree(range), reports.byFabric(range),
        reports.pending(), reports.purchases(range), reports.purchasesOfOtherDates(range), reports.stock(limit), reports.salesByDay(previousRange(range))]);

      const days = new Map();
      const dayRow = (date) => {
        if (!days.has(date)) days.set(date, { date, bills: 0, pieces: 0, sales: 0, cash: 0, upi: 0, other: 0, collected: 0 });
        return days.get(date);
      };
      const methods = {};
      for (const { _id: date, bills, pieces, sales: amount } of sales) Object.assign(dayRow(date), { bills, pieces, sales: amount });
      for (const { _id: { day, method }, amount } of collections) {
        const row = dayRow(day);
        row[OWN_COLUMN.includes(method) ? method : 'other'] += amount;
        row.collected += amount;
        methods[method] = (methods[method] ?? 0) + amount;
      }

      return {
        sales: { amount: sum(sales, 'sales'), bills: sum(sales, 'bills'), pieces: sum(sales, 'pieces'), previous: sum(earlier, 'sales') },
        collected: { amount: sum(collections, 'amount'), methods },
        pending: plain(pending, { bills: 0, balance: 0 }),
        purchases: { ...plain(purchases, { pieces: 0, amount: 0, gst: 0 }), other_dates: otherPurchases[0] ? plain(otherPurchases) : null },
        stock: plain(stock, { designs: 0, pieces: 0, cost: 0, low: 0 }),
        days: [...days.values()].sort((a, b) => b.date.localeCompare(a.date)),
        sarees: topSarees,
        fabrics,
      };
    },
  };
}
