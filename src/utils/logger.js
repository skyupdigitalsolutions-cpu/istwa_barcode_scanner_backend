import pino from 'pino';

export const createLogger = (env) => pino({
  level: env === 'test' ? 'silent' : 'info',
  redact: ['req.headers.cookie', 'req.headers.authorization', 'req.headers["x-phone-token"]', 'req.headers["x-proxy-secret"]', 'res.headers["set-cookie"]'],
});
