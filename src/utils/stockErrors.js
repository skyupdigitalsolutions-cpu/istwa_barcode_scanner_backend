import { AppError } from './AppError.js';

export const notEnoughStock = (name, left) => new AppError(409, 'NOT_ENOUGH_STOCK', left > 0
  ? `Only ${left} of ${name} in stock. Reduce the quantity, or correct the stock in Sarees.`
  : `${name} is out of stock. If you have more pieces, add them in Sarees first.`);
