import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { AppError } from '../utils/AppError.js';
import { notEnoughStock } from '../utils/stockErrors.js';

const MINUTE = 60 * 1000;
const CODE_TIME = 5 * MINUTE;
const IDLE_TIME = 12 * 60 * MINUTE;
const KEPT_EVENTS = 100;
const PAIRS_PER_USER = 5;

const secret = () => randomBytes(16).toString('base64url');
const sixDigits = () => String(randomInt(1000000)).padStart(6, '0');
const notConnected = () => new AppError(401, 'PHONE_NOT_CONNECTED',
  'This phone is not connected. Click "Use phone as scanner" on the computer and connect it again.');

// A phone can only send barcodes to one computer. It cannot open sarees, invoices or settings.
// Connections are kept in memory: after a server restart, connect the phone again.
export function phoneScannerService({ sareeService, isAllowedOrigin, now = Date.now }) {
  const pairs = new Map();

  function removeOld(userId) {
    for (const pair of pairs.values()) if (now() - pair.usedAt > IDLE_TIME) pairs.delete(pair.id);
    const own = [...pairs.values()].filter((pair) => pair.userId === userId);
    own.slice(0, Math.max(0, own.length - PAIRS_PER_USER + 1)).forEach((pair) => pairs.delete(pair.id));
  }

  const findByCode = (code) => [...pairs.values()].find((pair) => pair.code === code && pair.codeUntil > now());

  function newCode() {
    let code = sixDigits();
    while (findByCode(code)) code = sixDigits();
    return code;
  }

  function publish(pair, type, data) {
    pair.events.push({ id: pair.nextId, type, data });
    pair.nextId += 1;
    if (pair.events.length > KEPT_EVENTS) pair.events.shift();
    pair.listeners.forEach((send) => send(pair.events.at(-1)));
  }

  function findOwn(id, userId) {
    const pair = pairs.get(id);
    if (!pair || pair.userId !== String(userId)) throw new AppError(404, 'NOT_FOUND', 'Connect the phone again.');
    return pair;
  }

  return {
    pair(address, userId) {
      if (!isAllowedOrigin(new URL(address).origin)) throw new AppError(422, 'VALIDATION_FAILED', 'This address cannot be used for the phone.');
      const user = String(userId);
      removeOld(user);
      const pair = { id: randomUUID(), userId: user, code: newCode(), codeUntil: now() + CODE_TIME, token: null,
        usedAt: now(), listeners: new Set(), events: [], nextId: 1, scans: new Map() };
      pairs.set(pair.id, pair);
      return { id: pair.id, code: pair.code, link: `${new URL(address).origin}/phone` };
    },

    // Sends events to the computer, starting with any it missed while reconnecting.
    listen(id, userId, lastId, send) {
      const pair = findOwn(id, userId);
      send({ type: 'state', data: { connected: Boolean(pair.token) } });
      if (lastId) pair.events.filter((event) => event.id > lastId).forEach(send);
      pair.listeners.add(send);
      return () => pair.listeners.delete(send);
    },

    disconnect(id, userId) {
      findOwn(id, userId);
      pairs.delete(id);
    },

    join(code) {
      const pair = findByCode(code);
      if (!pair) throw new AppError(401, 'CODE_NOT_ACCEPTED', 'This code is wrong or too old. Check the code on the computer, or click New code there.');
      pair.code = null;
      pair.token = secret();
      pair.usedAt = now();
      publish(pair, 'joined', {});
      return { token: pair.token };
    },

    async scan(token, { barcode, scan_id: scanId }) {
      const pair = token && [...pairs.values()].find((item) => item.token === token);
      if (!pair) throw notConnected();
      pair.usedAt = now();
      if (pair.scans.has(scanId)) return pair.scans.get(scanId);
      if (pair.listeners.size === 0) throw new AppError(409, 'COMPUTER_NOT_READY', 'Open "New bill" on the computer, then scan again.');

      const saree = await sareeService.findForSale(barcode);
      if (saree.stock === 0) throw notEnoughStock(saree.name, 0);
      const answer = { name: saree.name };
      pair.scans.set(scanId, answer);
      if (pair.scans.size > KEPT_EVENTS) pair.scans.delete(pair.scans.keys().next().value);
      publish(pair, 'scan', saree);
      return answer;
    },
  };
}
