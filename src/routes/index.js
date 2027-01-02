import express, { Router } from 'express';
import { notFound } from '../middleware/errorHandler.js';
import { authRoutes } from './auth.routes.js';
import { barcodeRoutes } from './barcode.routes.js';
import { customerRoutes } from './customer.routes.js';
import { followUpRoutes } from './followUp.routes.js';
import { healthRoutes } from './health.routes.js';
import { invoiceRoutes } from './invoice.routes.js';
import { notebookRoutes } from './notebook.routes.js';
import { phoneRoutes, scannerRoutes } from './phoneScanner.routes.js';
import { purchaseRoutes } from './purchase.routes.js';
import { reportRoutes } from './report.routes.js';
import { sareeRoutes } from './saree.routes.js';
import { settingsRoutes } from './settings.routes.js';
import { trashRoutes } from './trash.routes.js';
import { userRoutes } from './user.routes.js';

export function createRoutes({ controllers, requireAuth, photoDir, db }, limits) {
  const router = Router();
  const photos = express.static(photoDir, { index: false, redirect: false, maxAge: '30d', immutable: true });

  router.use('/health', healthRoutes(db));
  router.use('/auth', authRoutes({ controller: controllers.auth, requireAuth, limits }));
  router.use('/sarees', sareeRoutes({ controller: controllers.saree, requireAuth }));
  router.use('/barcodes', barcodeRoutes({ controller: controllers.barcode, requireAuth }));
  router.use('/invoices', invoiceRoutes({ controller: controllers.invoice, share: controllers.shareInvoice, requireAuth, limits }));
  // WhatsApp services want an address that ends with the name of the file. The name itself is not checked.
  router.get(['/shared-invoices/:secret', '/shared-invoices/:secret/:name'], limits.sharedInvoice, controllers.shareInvoice.open);
  router.use('/purchases', purchaseRoutes({ controller: controllers.purchase, requireAuth, limits }));
  router.use('/customers', customerRoutes({ controller: controllers.customer, requireAuth }));
  router.use('/follow-ups', followUpRoutes({ controller: controllers.followUp, requireAuth }));
  router.use('/reports', reportRoutes({ controller: controllers.report, requireAuth }));
  router.use('/notebooks', notebookRoutes({ controller: controllers.notebook, requireAuth, limits }));
  router.use('/settings', settingsRoutes({ controller: controllers.settings, requireAuth }));
  router.use('/scanner', scannerRoutes({ controller: controllers.phoneScanner, requireAuth }));
  router.use('/phone', phoneRoutes({ controller: controllers.phoneScanner, limits }));
  router.use('/trash', trashRoutes({ controller: controllers.trash, requireAuth }));
  router.use('/users', userRoutes({ controller: controllers.user, requireAuth }));
  router.use('/photos', requireAuth, photos);
  router.get('/photos/:key', requireAuth, controllers.photo.get);
  router.use(notFound);
  return router;
}
