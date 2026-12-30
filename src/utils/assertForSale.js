import { AppError } from './AppError.js';

export function assertForSale(saree, barcode) {
  if (!saree) {
    throw new AppError(404, 'BARCODE_NOT_FOUND',
      `Barcode ${barcode} was not found. Check the label or search by saree name.`);
  }
  if (!saree.active) {
    throw new AppError(409, 'SAREE_HIDDEN',
      `${saree.name} is hidden and cannot be sold. Show it again in the saree list first.`);
  }
  return saree;
}
