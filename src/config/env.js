import path from 'node:path';
import { config as loadEnv } from 'dotenv';
import { z } from 'zod';
import { chooseReader } from '../utils/receiptReaders.js';

const emptyAsUndefined = z.string().optional().transform((value) => value?.trim() || undefined);

loadEnv({ quiet: true });

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  MONGODB_URI: z.string('Set MONGODB_URI').regex(/^mongodb(\+srv)?:\/\//, 'Must start with mongodb://'),
  MONGODB_DB: z.string().min(1).default('istwa_saree'),
  JWT_SECRET: z.string('Set JWT_SECRET').min(32, 'Use at least 32 random characters')
    .refine((value) => !value.startsWith('replace-'), 'Replace the example value'),
  APP_ORIGIN: z.url('Set APP_ORIGIN, for example http://localhost:5173')
    .transform((value) => new URL(value).origin),
  TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(0),
  PROXY_SECRET: z.string().optional().transform((value) => value || null)
    .refine((value) => !value || value.length >= 32, 'Use at least 32 random characters'),
  PHOTO_DIR: z.string().default('./photos').transform((dir) => path.resolve(dir)),
  OPENAI_API_KEY: emptyAsUndefined,
  ANTHROPIC_API_KEY: emptyAsUndefined,
  RECEIPT_MODEL: emptyAsUndefined,
  MSG91_AUTHKEY: emptyAsUndefined,
  MSG91_WHATSAPP_NUMBER: emptyAsUndefined,
  MSG91_NAMESPACE: emptyAsUndefined,
  WHATSAPP_TOKEN: emptyAsUndefined,
  WHATSAPP_PHONE_ID: emptyAsUndefined,
  WHATSAPP_PIN: emptyAsUndefined,
  WHATSAPP_TEMPLATE: emptyAsUndefined,
  WHATSAPP_LANGUAGE: emptyAsUndefined,
  WHATSAPP_OTP_TEMPLATE: emptyAsUndefined,
  FRONTEND_DIR: z.string().optional().transform((dir) => (dir ? path.resolve(dir) : null)),
});

export function readConfig(source = process.env) {
  const result = schema.safeParse(source);
  if (!result.success) {
    const problems = result.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`);
    throw new Error(`The .env file is missing or not complete. Run "npm run setup", or correct:\n${problems.join('\n')}`);
  }
  const env = result.data;
  if (env.NODE_ENV === 'production' && !env.APP_ORIGIN.startsWith('https://')) {
    throw new Error('Please correct the .env file:\n  APP_ORIGIN: must use https:// in production');
  }
  return {
    env: env.NODE_ENV,
    port: env.PORT,
    mongoUri: env.MONGODB_URI,
    dbName: env.MONGODB_DB,
    jwtSecret: env.JWT_SECRET,
    appOrigin: env.APP_ORIGIN,
    secureCookie: env.APP_ORIGIN.startsWith('https://'),
    trustProxy: env.TRUST_PROXY,
    proxySecret: env.PROXY_SECRET,
    photoDir: env.PHOTO_DIR,
    receipt: chooseReader(env),
    whatsapp: { token: env.WHATSAPP_TOKEN, phoneId: env.WHATSAPP_PHONE_ID, pin: env.WHATSAPP_PIN, template: env.WHATSAPP_TEMPLATE ?? 'invoice_ready', language: env.WHATSAPP_LANGUAGE ?? 'en',
      otpTemplate: env.WHATSAPP_OTP_TEMPLATE ?? 'login_code' },
    msg91: { authkey: env.MSG91_AUTHKEY, number: env.MSG91_WHATSAPP_NUMBER, namespace: env.MSG91_NAMESPACE },
    frontendDir: env.FRONTEND_DIR,
  };
}
