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
    required: ['barcode', 'name', 'price', 'hsn', 'gst_bp', 'active', 'created_at'],
    properties: { barcode: { bsonType: 'string', pattern: '^[0-9]{10}$' }, name: text,
      price: whole, hsn: text, gst_bp: whole, active: { bsonType: 'bool' }, created_at: date },
  },
  invoices: {
    bsonType: 'object',
    required: ['invoice_no', 'request_id', 'status', 'lines', 'totals', 'shop', 'created_at'],
    properties: { invoice_no: { bsonType: 'string', maxLength: 16 }, request_id: text,
      status: { enum: ['active', 'cancelled'] }, created_at: date,
      lines: { bsonType: 'array', minItems: 1, maxItems: 100 },
      totals: { bsonType: 'object', required: ['taxable', 'cgst', 'sgst', 'igst', 'total'],
        properties: { taxable: whole, cgst: whole, sgst: whole, igst: whole, total: whole } } },
  },
  counters: { bsonType: 'object', required: ['seq'], properties: { seq: whole } },
  settings: { bsonType: 'object', required: ['name', 'gstin', 'state_code', 'invoice_prefix'] },
};
