import { BARCODE_PATTERN } from '#shared';

const whole = { bsonType: ['int', 'long', 'double'], multipleOf: 1, minimum: 0 };
const text = { bsonType: 'string' };
const date = { bsonType: 'date' };

export const validators = {
  users: {
    bsonType: 'object',
    required: ['name', 'login', 'password_hash', 'role', 'active', 'token_version', 'created_at'],
    properties: { name: text, login: text, password_hash: text, role: { enum: ['owner', 'staff'] },
      active: { bsonType: 'bool' }, token_version: whole, created_at: date },
  },
  sarees: {
    bsonType: 'object',
    required: ['barcode', 'name', 'price', 'active', 'created_at'],
    properties: { barcode: { bsonType: 'string', pattern: BARCODE_PATTERN.source }, name: text,
      price: whole, stock: whole, hsn: { bsonType: ['string', 'null'] }, gst_bp: { ...whole, bsonType: [...whole.bsonType, 'null'] }, active: { bsonType: 'bool' }, created_at: date },
  },
  invoices: {
    bsonType: 'object',
    required: ['request_id', 'status', 'lines', 'totals', 'shop', 'created_at'],
    properties: { invoice_no: { bsonType: 'string', maxLength: 16 }, request_id: text,
      status: { enum: ['active', 'pending', 'cancelled'] }, created_at: date,
      lines: { bsonType: 'array', minItems: 1, maxItems: 100 },
      totals: { bsonType: 'object', required: ['taxable', 'cgst', 'sgst', 'igst', 'total'],
        properties: { taxable: whole, cgst: whole, sgst: whole, igst: whole, total: whole } } },
  },
  purchases: {
    bsonType: 'object',
    required: ['saree_id', 'date', 'qty', 'created_at'],
    properties: { saree_id: { bsonType: 'objectId' }, date: text, qty: whole, created_at: date },
  },
  customers: {
    bsonType: 'object',
    required: ['phone', 'created_at'],
    properties: { phone: text, name: { bsonType: ['string', 'null'] }, created_at: date },
  },
  follow_ups: {
    bsonType: 'object',
    required: ['ref', 'customer_id', 'date', 'done', 'created_at'],
    properties: { ref: text, customer_id: { bsonType: 'objectId' }, date: text, done: { bsonType: 'bool' }, created_at: date },
  },
  notebooks: { bsonType: 'object', required: ['name', 'salt', 'locked_key', 'created_by', 'created_at'] },
  note_entries: { bsonType: 'object', required: ['notebook_id', 'locked'] },
  trash: { bsonType: 'object', required: ['type', 'name', 'deleted_at'],
    properties: { type: { enum: ['saree', 'customer', 'purchase', 'notebook', 'note'] }, name: text, deleted_at: date } },
  trash_docs: { bsonType: 'object', required: ['item_id', 'from', 'doc'] },
  counters: { bsonType: 'object', required: ['seq'], properties: { seq: whole } },
  settings: { bsonType: 'object', required: ['name', 'gstin', 'state_code', 'invoice_prefix'] },
};
