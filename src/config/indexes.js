export const indexes = {
  users: [{ key: { login: 1 }, name: 'login_unique', unique: true }],
  sarees: [
    { key: { barcode: 1 }, name: 'barcode_unique', unique: true },
    { key: { old_barcode: 1 }, name: 'old_barcode_unique', unique: true,
      partialFilterExpression: { old_barcode: { $type: 'string' } } },
    { key: { sku: 1 }, name: 'sku_unique', unique: true,
      partialFilterExpression: { sku: { $type: 'string' } } },
    { key: { import_ref: 1 }, name: 'import_ref_unique', unique: true,
      partialFilterExpression: { import_ref: { $type: 'string' } } },
    { key: { active: 1, name: 1 }, name: 'active_name' },
    { key: { created_at: -1 }, name: 'newest' },
  ],
  invoices: [
    // A sale that is not fully paid has no invoice number yet.
    { key: { invoice_no: 1 }, name: 'invoice_no_once', unique: true,
      partialFilterExpression: { invoice_no: { $type: 'string' } } },
    { key: { status: 1, created_at: -1 }, name: 'status_newest' },
    { key: { request_id: 1 }, name: 'request_id_unique', unique: true },
    { key: { created_at: -1 }, name: 'newest' },
    { key: { 'customer.phone': 1 }, name: 'customer_phone' },
    { key: { share_token: 1 }, name: 'share_token_unique', unique: true, partialFilterExpression: { share_token: { $type: 'string' } } },
  ],
  purchases: [
    { key: { ref: 1 }, name: 'ref_unique', unique: true, partialFilterExpression: { ref: { $type: 'string' } } },
    { key: { date: -1, created_at: -1 }, name: 'newest' },
    { key: { receipt_id: 1 }, name: 'receipt', partialFilterExpression: { receipt_id: { $type: 'string' } } },
  ],
  customers: [
    { key: { phone: 1 }, name: 'phone_unique', unique: true },
    { key: { updated_at: -1 }, name: 'newest' },
  ],
  follow_ups: [
    { key: { ref: 1 }, name: 'ref_unique', unique: true },
    { key: { done: 1, date: 1 }, name: 'open_date' },
    { key: { customer_id: 1 }, name: 'customer' },
  ],
  password_resets: [{ key: { first_at: 1 }, name: 'remove_after_a_day', expireAfterSeconds: 24 * 60 * 60 }],
  trash: [{ key: { deleted_at: -1 }, name: 'newest' }],
  trash_docs: [{ key: { item_id: 1 }, name: 'item' }],
  note_entries: [{ key: { notebook_id: 1 }, name: 'notebook' }],
};

// Replaced by the indexes above.
export const oldIndexes = [['invoices', 'invoice_no_unique']];
