import { NOT_RECORDED } from '#shared';
import { endOfIndianDay, startOfIndianDay } from '../utils/indianDay.js';

const dayOf = (field) => ({ $dateToString: { date: field, format: '%Y-%m-%d', timezone: 'Asia/Kolkata' } });
const TOP = 10;
// What the customer paid for a line, with GST.
const LINE_TOTAL = { $add: ['$lines.taxable', '$lines.cgst', '$lines.sgst', '$lines.igst'] };

const PURCHASE_TOTAL = { $group: { _id: null, pieces: { $sum: '$qty' }, gst: { $sum: { $ifNull: ['$gst', 0] } }, from: { $min: '$date' }, to: { $max: '$date' },
  amount: { $sum: { $add: [{ $multiply: ['$qty', { $ifNull: ['$price', 0] }] }, { $ifNull: ['$gst', 0] }] } } } };

export function reportRepository(db) {
  const run = (name, steps) => db.collection(name).aggregate(steps).toArray();
  // A pending sale counts as sold. A cancelled one does not.
  const soldBetween = ({ from, to }) => ({ $match: { status: { $in: ['active', 'pending'] },
    created_at: { $gte: startOfIndianDay(from), $lte: endOfIndianDay(to) } } });

  return {
    salesByDay: (range) => run('invoices', [soldBetween(range),
      { $group: { _id: dayOf('$created_at'), bills: { $sum: 1 }, sales: { $sum: '$totals.total' }, pieces: { $sum: { $sum: '$lines.qty' } } } }]),

    // By the date of the payment, or the day it was entered when no date was given.
    collectionsByDay: ({ from, to }) => run('invoices', [
      { $match: { status: { $in: ['active', 'pending'] } } },
      { $project: { payment: { $ifNull: ['$payments', [{ method: NOT_RECORDED, amount: '$totals.total', at: '$created_at' }]] } } },
      { $unwind: '$payment' },
      { $group: { _id: { day: { $ifNull: ['$payment.date', dayOf('$payment.at')] }, method: '$payment.method' }, amount: { $sum: '$payment.amount' } } },
      { $match: { '_id.day': { $gte: from, $lte: to } } }]),

    bySaree: (range) => run('invoices', [soldBetween(range), { $unwind: '$lines' },
      { $group: { _id: { $ifNull: ['$lines.saree_id', '$lines.name'] }, name: { $last: '$lines.name' }, pieces: { $sum: '$lines.qty' }, amount: { $sum: LINE_TOTAL } } },
      { $sort: { pieces: -1, amount: -1, _id: 1 } }, { $limit: TOP }]),

    byFabric: (range) => run('invoices', [soldBetween(range), { $unwind: '$lines' },
      { $lookup: { from: 'sarees', localField: 'lines.saree_id', foreignField: '_id', as: 'saree' } },
      { $group: { _id: { $toUpper: { $trim: { input: { $ifNull: [{ $first: '$saree.fabric' }, 'Not set'] } } } },
        pieces: { $sum: '$lines.qty' }, amount: { $sum: LINE_TOTAL } } },
      { $sort: { amount: -1, _id: 1 } }]),

    pending: () => run('invoices', [{ $match: { status: 'pending' } },
      { $group: { _id: null, bills: { $sum: 1 }, balance: { $sum: { $subtract: ['$totals.total', { $sum: '$payments.amount' }] } } } }]),

    // By the date on the supplier's bill.
    purchases: ({ from, to }) => run('purchases', [{ $match: { date: { $gte: from, $lte: to } } }, PURCHASE_TOTAL]),

    // Entered in these dates, but the bill of the supplier has another date, so they are not in the number above.
    purchasesOfOtherDates: ({ from, to }) => run('purchases', [
      { $match: { created_at: { $gte: startOfIndianDay(from), $lte: endOfIndianDay(to) }, $or: [{ date: { $lt: from } }, { date: { $gt: to } }] } }, PURCHASE_TOTAL]),

    stock: (limit) => run('sarees', [{ $match: { active: true } },
      { $group: { _id: null, designs: { $sum: 1 }, pieces: { $sum: '$stock' },
        cost: { $sum: { $multiply: [{ $ifNull: ['$stock', 0] }, { $ifNull: ['$purchase_price', 0] }] } },
        low: { $sum: { $cond: [{ $and: [{ $isNumber: '$stock' }, { $lte: ['$stock', limit ?? -1] }] }, 1, 0] } } } }]),
  };
}
