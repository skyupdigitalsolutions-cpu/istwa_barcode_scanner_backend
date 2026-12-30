import { createHash, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import { AppError } from '../utils/AppError.js';

const hash = (value) => createHash('sha256').update(String(value ?? '')).digest();

// Used when the website is on Cloudflare: only it knows the secret, so nobody can go around it.
// It also sends the visitor's address, which the limits for wrong passwords and codes need.
export function trustedProxy(secret) {
  const expected = hash(secret);
  return (req, res, next) => {
    if (!secret || req.path === '/health') return next();
    if (!timingSafeEqual(hash(req.get('x-proxy-secret')), expected)) {
      throw new AppError(403, 'NOT_ALLOWED', 'Please open the software from its website address');
    }
    const ip = req.get('x-client-ip');
    if (isIP(ip ?? '')) Object.defineProperty(req, 'ip', { value: ip });
    return next();
  };
}
