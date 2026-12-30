import { randomUUID } from 'node:crypto';
import { pinoHttp } from 'pino-http';

export const requestLog = (logger) => pinoHttp({
  logger,
  genReqId: () => randomUUID().slice(0, 8),
  autoLogging: { ignore: (req) => req.url === '/api/health' },
  serializers: { req: ({ id, method, url }) => ({ id, method, url: url.split('?')[0] }) },
});
