import cookieParser from 'cookie-parser';
import express from 'express';
import { errorHandler } from './middleware/errorHandler.js';
import { createLimits } from './middleware/rateLimit.js';
import { requestLog } from './middleware/requestLog.js';
import { requireSameOrigin } from './middleware/requireSameOrigin.js';
import { securityHeaders } from './middleware/securityHeaders.js';
import { serveFrontend } from './middleware/serveFrontend.js';
import { trustedProxy } from './middleware/trustedProxy.js';
import { createRoutes } from './routes/index.js';
import { createOriginCheck } from './utils/allowedOrigin.js';

export function createApp({ config, container, logger }) {
  const app = express();
  const limits = createLimits();

  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);
  app.use(requestLog(logger));
  app.use(securityHeaders);
  app.use('/api', trustedProxy(config.proxySecret), limits.api, limits.images, requireSameOrigin(createOriginCheck(config)));
  app.use('/api', express.json({ limit: '100kb' }), cookieParser());
  app.use('/api', createRoutes(container, limits));
  if (config.frontendDir) app.use(serveFrontend(config.frontendDir));
  app.use(errorHandler);
  return app;
}
