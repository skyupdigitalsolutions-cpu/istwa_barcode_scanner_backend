import { Router } from 'express';
import { addPaymentSchema, cancelInvoiceSchema, customerSchema, idParamsSchema, invoiceQuerySchema, invoiceSchema, OWNER, sendInvoiceSchema } from '#shared';
import { requireRole } from '../middleware/requireRole.js';
import { validateBody, validateParams, validateQuery } from '../middleware/validate.js';

export function invoiceRoutes({ controller, share, requireAuth, limits }) {
  const router = Router();
  const id = validateParams(idParamsSchema);
  router.use(requireAuth);
  router.get('/', validateQuery(invoiceQuerySchema), controller.list);
  router.post('/', validateBody(invoiceSchema), controller.create);
  router.get('/:id', id, controller.get);
  router.get('/:id/pdf', id, share.download);
  router.post('/:id/link', id, share.link);
  router.post('/:id/whatsapp', limits.whatsapp, id, validateBody(sendInvoiceSchema), share.whatsapp);
  router.post('/:id/payments', id, validateBody(addPaymentSchema), controller.addPayment);
  router.put('/:id/customer', requireRole(OWNER), id, validateBody(customerSchema), controller.changeCustomer);
  router.post('/:id/cancel', requireRole(OWNER), id, validateBody(cancelInvoiceSchema), controller.cancel);
  return router;
}
