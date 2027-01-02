import argon2 from 'argon2';
import { OWNER } from '#shared';
import { AppError } from '../utils/AppError.js';
import { emptyAsNull } from '../utils/emptyAsNull.js';

export function userService({ runInTransaction, users, counters, logger }) {
  return {
    list: () => users.list(),

    async create({ password, ...input }) {
      const now = new Date();
      const user = await users.insert({ ...emptyAsNull(['phone'], input), password_hash: await argon2.hash(password),
        active: true, token_version: 1, created_at: now, updated_at: now });
      logger.info({ event: 'user_created', user_id: String(user._id) }, 'User created');
      return user;
    },

    async update(id, { password, ...input }) {
      const passwordHash = password && (await argon2.hash(password));
      return runInTransaction(async (session) => {
        // Changes to users wait for each other, so two owners cannot remove each other.
        await counters.next('user-changes', session);
        const before = await users.findById(id, session);
        if (!before) throw new AppError(404, 'NOT_FOUND', 'This login was not found. Refresh the list.');

        const change = { ...emptyAsNull(['phone'], input), ...(passwordHash && { password_hash: passwordHash }) };
        const endSessions = Boolean(passwordHash) || !input.active || input.role !== before.role;
        const staysOwner = input.active && input.role === OWNER;
        if (!staysOwner && (await users.countOtherOwners(id, session)) === 0) {
          throw new AppError(409, 'LAST_OWNER', 'At least one active owner is needed.');
        }
        const user = await users.update(id, change, { endSessions, session });
        logger.info({ event: 'user_changed', user_id: String(id) }, 'User changed');
        return user;
      });
    },
  };
}
