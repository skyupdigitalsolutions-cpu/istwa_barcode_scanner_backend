import { notEnoughStock, useBarcode } from '../utils/stockErrors.js';

// Sarees without a stock number are not counted, so they can always be sold.
export function stockService({ sarees }) {
  function addUp(total, lines, sign) {
    for (const line of lines.filter((item) => item.stock_counted)) {
      const id = String(line.saree_id);
      total.set(id, { name: line.name, qty: (total.get(id)?.qty ?? 0) + sign * line.qty });
    }
    return total;
  }

  return {
    async assertNotInList(name, session) {
      if (await sarees.findCountedByName(name, session)) throw useBarcode(name);
    },

    // For a corrected bill, the pieces of the old bill come back first. Everything is checked before anything changes.
    async take(lines, oldLines, session) {
      const needed = [...addUp(addUp(new Map(), lines, 1), oldLines, -1)].filter(([, { qty }]) => qty !== 0);
      const old = addUp(new Map(), oldLines, 1);
      for (const [id, { name, qty }] of needed) {
        const { stock } = await sarees.findById(id, session);
        if (stock < qty) throw notEnoughStock(name, stock + (old.get(id)?.qty ?? 0));
      }
      for (const [id, { name, qty }] of needed) {
        if (!await sarees.changeStock(id, -qty, session)) throw notEnoughStock(name, 0);
      }
    },

    async giveBack(lines, session) {
      for (const [id, { qty }] of addUp(new Map(), lines, 1)) await sarees.changeStock(id, qty, session);
    },
  };
}
