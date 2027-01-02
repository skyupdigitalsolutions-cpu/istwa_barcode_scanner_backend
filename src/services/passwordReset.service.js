import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import argon2 from 'argon2';
import { resetPhoneOf } from '#shared';
import { AppError } from '../utils/AppError.js';

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;
const VALID = 10 * MINUTE;
const MAX_TRIES = 5;
const CODES_A_DAY = 5;

// A forgotten password is set again with a code that is sent to the WhatsApp number of the login.
export function passwordResetService({ users, resets, whatsapp, secret, logger }) {
  const hash = (user, code) => createHmac('sha256', secret).update(`password-reset|${user._id}|${code}`).digest('hex');
  const wrongCode = () => {
    const message = 'This code is wrong or too old';
    return new AppError(422, 'WRONG_CODE', message, [{ field: 'code', message }]);
  };

  async function send(login) {
    const user = await users.findActiveByLogin(login);
    const phone = user && resetPhoneOf(user);
    if (!phone) return logger.warn({ event: 'reset_not_possible' }, 'Forgotten password: no such login, or no WhatsApp number');
    const now = Date.now();
    const before = await resets.find(user._id);
    const isSameDay = before && now - before.first_at < DAY;
    // The earlier code stays valid, so a second click on the button does no harm.
    if (isSameDay && (now - before.sent_at < MINUTE || before.sent >= CODES_A_DAY)) {
      return logger.warn({ event: 'reset_limit', user_id: String(user._id) }, 'Forgotten password: too many codes');
    }
    const code = String(randomInt(1000000)).padStart(6, '0');
    await resets.save({ _id: user._id, code_hash: hash(user, code), tries: 0, expires_at: new Date(now + VALID),
      sent_at: new Date(now), sent: isSameDay ? before.sent + 1 : 1, first_at: isSameDay ? before.first_at : new Date(now) });
    await whatsapp.sendCode({ phone, code });
    return logger.info({ event: 'reset_code_sent', user_id: String(user._id) }, 'Forgotten password: code sent');
  }

  return {
    // The answer comes at once and is always the same, so nobody can find out which logins exist.
    request(login) {
      if (!whatsapp.sendCode) {
        throw new AppError(503, 'RESET_NOT_SET_UP', 'Codes by WhatsApp are not set up yet. Ask the owner to set a new password for you in Settings.');
      }
      send(login).catch((error) => logger.error({ event: 'reset_failed' }, `Forgotten password: the code was not sent. ${error.message}`));
    },

    async reset({ login, code, new_password: password }) {
      const user = await users.findActiveByLogin(login);
      const reset = user && await resets.countTry(user._id, MAX_TRIES);
      const given = user && hash(user, code);
      if (!reset || !timingSafeEqual(Buffer.from(reset.code_hash), Buffer.from(given)) || !await resets.use(user._id, given)) {
        logger.warn({ event: 'reset_wrong_code' }, 'Forgotten password: wrong code');
        throw wrongCode();
      }
      await users.update(user._id, { password_hash: await argon2.hash(password) }, { endSessions: true });
      logger.info({ event: 'password_reset', user_id: String(user._id) }, 'Password set again with a WhatsApp code');
    },
  };
}
