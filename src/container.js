import { authController } from './controllers/auth.controller.js';
import { barcodeController } from './controllers/barcode.controller.js';
import { customerController } from './controllers/customer.controller.js';
import { followUpController } from './controllers/followUp.controller.js';
import { invoiceController } from './controllers/invoice.controller.js';
import { notebookController } from './controllers/notebook.controller.js';
import { photoController } from './controllers/photo.controller.js';
import { phoneScannerController } from './controllers/phoneScanner.controller.js';
import { purchaseController } from './controllers/purchase.controller.js';
import { reportController } from './controllers/report.controller.js';
import { sareeController } from './controllers/saree.controller.js';
import { settingsController } from './controllers/settings.controller.js';
import { shareInvoiceController } from './controllers/shareInvoice.controller.js';
import { trashController } from './controllers/trash.controller.js';
import { userController } from './controllers/user.controller.js';
import { requireAuth } from './middleware/requireAuth.js';
import { counterRepository } from './repositories/counter.repository.js';
import { customerRepository } from './repositories/customer.repository.js';
import { followUpRepository } from './repositories/followUp.repository.js';
import { invoiceRepository } from './repositories/invoice.repository.js';
import { notebookRepository } from './repositories/notebook.repository.js';
import { passwordResetRepository } from './repositories/passwordReset.repository.js';
import { pictureRepository } from './repositories/picture.repository.js';
import { purchaseRepository } from './repositories/purchase.repository.js';
import { reportRepository } from './repositories/report.repository.js';
import { sareeRepository } from './repositories/saree.repository.js';
import { settingsRepository } from './repositories/settings.repository.js';
import { trashRepository } from './repositories/trash.repository.js';
import { userRepository } from './repositories/user.repository.js';
import { authService as createAuthService } from './services/auth.service.js';
import { barcodeService as createBarcodeService } from './services/barcode.service.js';
import { customerService as createCustomerService } from './services/customer.service.js';
import { followUpService as createFollowUpService } from './services/followUp.service.js';
import { invoiceService as createInvoiceService } from './services/invoice.service.js';
import { invoicePdfService } from './services/invoicePdf.service.js';
import { msg91Service } from './services/msg91.service.js';
import { notebookService } from './services/notebook.service.js';
import { passwordResetService } from './services/passwordReset.service.js';
import { phoneScannerService } from './services/phoneScanner.service.js';
import { photoService } from './services/photo.service.js';
import { purchaseService } from './services/purchase.service.js';
import { receiptService } from './services/receipt.service.js';
import { reportService } from './services/report.service.js';
import { sareeService as createSareeService } from './services/saree.service.js';
import { settingsService as createSettingsService } from './services/settings.service.js';
import { shareInvoiceService } from './services/shareInvoice.service.js';
import { stockService } from './services/stock.service.js';
import { trashService } from './services/trash.service.js';
import { userService as createUserService } from './services/user.service.js';
import { whatsappService } from './services/whatsapp.service.js';
import { createOriginCheck } from './utils/allowedOrigin.js';
import { createRunInTransaction, createRunOneAtATime } from './utils/runInTransaction.js';
import { createTokens } from './utils/tokens.js';

// The only place where the parts of the server are connected to each other.
export function createContainer({ client, db, hasTransactions, config, logger }) {
  const runInTransaction = hasTransactions ? createRunInTransaction(client) : createRunOneAtATime();
  const tokens = createTokens(config.jwtSecret);
  const photos = photoService({ photoDir: config.photoDir, pictures: pictureRepository(db) });

  const sarees = sareeRepository(db);
  const invoices = invoiceRepository(db);
  const counters = counterRepository(db);
  const users = userRepository(db);
  const customers = customerRepository(db);
  const followUps = followUpRepository(db);
  const purchases = purchaseRepository(db);
  const notebooks = notebookRepository(db);
  const trash = trashRepository(db);

  const whatsapp = config.msg91?.authkey && config.msg91.number
    ? msg91Service({ ...config.whatsapp, ...config.msg91, appOrigin: config.appOrigin, logger }) : whatsappService({ ...config.whatsapp, logger });
  const settingsService = createSettingsService({ settings: settingsRepository(db), photos, whatsapp, logger });
  const sareeService = createSareeService({ runInTransaction, sarees, counters, settings: settingsService, photos, trash, logger });
  const customerService = createCustomerService({ runInTransaction, customers, invoices, trash, logger });
  const followUpService = createFollowUpService({ followUps, customers, customerService, invoices });
  const invoiceService = createInvoiceService({ runInTransaction, sarees, invoices, counters,
    settings: settingsService, stock: stockService({ sarees }), followUps: followUpService, logger });
  const shareInvoice = shareInvoiceService({ invoices, whatsapp, appOrigin: config.appOrigin, logger,
    invoicePdf: invoicePdfService({ photos, settings: settingsService, logger }) });
  const authService = createAuthService({ users, tokens, logger });
  const passwordReset = passwordResetService({ users, resets: passwordResetRepository(db), whatsapp, secret: config.jwtSecret, logger });
  const userService = createUserService({ runInTransaction, users, counters, logger });

  const barcodeService = createBarcodeService();
  const phoneScanner = phoneScannerService({ sareeService, isAllowedOrigin: createOriginCheck(config) });

  return {
    db,
    addOldCustomers: customerService.addFromOldBills,
    connectWhatsapp: whatsapp.connect,
    keepPictures: settingsService.keepPictures,
    renewOldBarcodes: sareeService.renewOldBarcodes,
    photoDir: config.photoDir,
    requireAuth: requireAuth({ tokens, users }),
    controllers: {
      auth: authController({ authService, passwordReset, secureCookie: config.secureCookie }),
      barcode: barcodeController({ barcodeService }),
      customer: customerController({ customerService }),
      followUp: followUpController({ followUpService }),
      invoice: invoiceController({ invoiceService }),
      notebook: notebookController({ notebookService: notebookService({ runInTransaction, notebooks, trash, logger }) }),
      photo: photoController({ photos }),
      phoneScanner: phoneScannerController({ phoneScanner, barcodeService }),
      purchase: purchaseController({
        purchaseService: purchaseService({ runInTransaction, sarees, sareeService, purchases, settings: settingsService, trash, logger }),
        receiptService: receiptService({ ...config.receipt, sarees, logger }),
      }),
      report: reportController({ reportService: reportService({ reports: reportRepository(db), settings: settingsService }) }),
      saree: sareeController({ sareeService }),
      shareInvoice: shareInvoiceController({ shareInvoice }),
      settings: settingsController({ settingsService }),
      trash: trashController({ trashService: trashService({ runInTransaction, trash, sarees, purchases, notebooks, logger }) }),
      user: userController({ userService }),
    },
  };
}
