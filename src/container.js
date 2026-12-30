import { authController } from './controllers/auth.controller.js';
import { barcodeController } from './controllers/barcode.controller.js';
import { invoiceController } from './controllers/invoice.controller.js';
import { phoneScannerController } from './controllers/phoneScanner.controller.js';
import { sareeController } from './controllers/saree.controller.js';
import { settingsController } from './controllers/settings.controller.js';
import { userController } from './controllers/user.controller.js';
import { requireAuth } from './middleware/requireAuth.js';
import { counterRepository } from './repositories/counter.repository.js';
import { invoiceRepository } from './repositories/invoice.repository.js';
import { sareeRepository } from './repositories/saree.repository.js';
import { settingsRepository } from './repositories/settings.repository.js';
import { userRepository } from './repositories/user.repository.js';
import { authService as createAuthService } from './services/auth.service.js';
import { barcodeService as createBarcodeService } from './services/barcode.service.js';
import { invoiceService as createInvoiceService } from './services/invoice.service.js';
import { phoneScannerService } from './services/phoneScanner.service.js';
import { photoService } from './services/photo.service.js';
import { sareeService as createSareeService } from './services/saree.service.js';
import { settingsService as createSettingsService } from './services/settings.service.js';
import { userService as createUserService } from './services/user.service.js';
import { createOriginCheck } from './utils/allowedOrigin.js';
import { createRunInTransaction, createRunOneAtATime } from './utils/runInTransaction.js';
import { createTokens } from './utils/tokens.js';

// The only place where the parts of the server are connected to each other.
export function createContainer({ client, db, hasTransactions, config, logger }) {
  const runInTransaction = hasTransactions ? createRunInTransaction(client) : createRunOneAtATime();
  const tokens = createTokens(config.jwtSecret);
  const photos = photoService({ photoDir: config.photoDir });

  const sarees = sareeRepository(db);
  const invoices = invoiceRepository(db);
  const counters = counterRepository(db);
  const users = userRepository(db);

  const settingsService = createSettingsService({ settings: settingsRepository(db), photos, logger });
  const sareeService = createSareeService({ runInTransaction, sarees, counters, settings: settingsService, photos });
  const invoiceService = createInvoiceService({ runInTransaction, sarees, invoices, counters,
    settings: settingsService, logger });
  const authService = createAuthService({ users, tokens, logger });
  const userService = createUserService({ runInTransaction, users, counters, logger });

  const barcodeService = createBarcodeService();
  const phoneScanner = phoneScannerService({ sareeService, isAllowedOrigin: createOriginCheck(config) });

  return {
    db,
    photoDir: config.photoDir,
    requireAuth: requireAuth({ tokens, users }),
    controllers: {
      auth: authController({ authService, secureCookie: config.secureCookie }),
      barcode: barcodeController({ barcodeService }),
      invoice: invoiceController({ invoiceService }),
      phoneScanner: phoneScannerController({ phoneScanner, barcodeService }),
      saree: sareeController({ sareeService }),
      settings: settingsController({ settingsService }),
      user: userController({ userService }),
    },
  };
}
