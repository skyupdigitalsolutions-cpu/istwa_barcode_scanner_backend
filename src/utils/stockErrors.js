import { AppError } from './AppError.js';

// A saree of the list cannot be typed by hand, because that would sell more than the stock.
export const useBarcode = (name) => new AppError(409, 'USE_BARCODE',
  `${name} is in your saree list. Add it with its barcode or the search, so its stock is counted.`);

export const notEnoughStock = (name, left) => new AppError(409, 'NOT_ENOUGH_STOCK', left > 0
  ? `Only ${left} of ${name} in stock. Reduce the quantity, or correct the stock in Sarees.`
  : `${name} is out of stock. If you have more pieces, add them in Sarees first.`);
