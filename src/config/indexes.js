export const indexes = {
  users: [{ key: { login: 1 }, name: 'login_unique', unique: true }],
  sarees: [
    { key: { barcode: 1 }, name: 'barcode_unique', unique: true },
    { key: { sku: 1 }, name: 'sku_unique', unique: true,
      partialFilterExpression: { sku: { $type: 'string' } } },
    { key: { import_ref: 1 }, name: 'import_ref_unique', unique: true,
      partialFilterExpression: { import_ref: { $type: 'string' } } },
    { key: { active: 1, name: 1 }, name: 'active_name' },
    { key: { created_at: -1 }, name: 'newest' },
  ],
  invoices: [
    { key: { invoice_no: 1 }, name: 'invoice_no_unique', unique: true },
    { key: { request_id: 1 }, name: 'request_id_unique', unique: true },
    { key: { created_at: -1 }, name: 'newest' },
    { key: { 'customer.phone': 1 }, name: 'customer_phone' },
  ],
};
