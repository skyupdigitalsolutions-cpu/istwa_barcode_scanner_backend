import argon2 from 'argon2';
import { AppError } from '../utils/AppError.js';

export const toPublic = (user) => ({ id: String(user._id), name: user.name, login: user.login, role: user.role });

export function authService({ users, tokens, logger }) {
  // Checked when the login does not exist, so both cases take the same time.
  const dummyHash = argon2.hash('not-a-real-password');

  return {
    async login({ login, password }) {
      const user = await users.findActiveByLogin(login);
      const correct = await argon2.verify(user?.password_hash ?? (await dummyHash), password);
      if (!user || !correct) {
        logger.warn({ event: 'login_failed' }, 'Login failed');
        throw new AppError(401, 'LOGIN_FAILED', 'Login or password is incorrect');
      }
      return { token: tokens.sign(user), user: toPublic(user) };
    },

    async changePassword(userId, { current_password: current, new_password: next }) {
      const user = await users.findActiveById(userId);
      if (!(await argon2.verify(user.password_hash, current))) {
        const message = 'Current password is incorrect';
        throw new AppError(422, 'VALIDATION_FAILED', message, [{ field: 'current_password', message }]);
      }
      await users.update(userId, { password_hash: await argon2.hash(next) }, { endSessions: true });
      logger.info({ event: 'password_changed', user_id: String(userId) }, 'Password changed');
      return tokens.sign(await users.findActiveById(userId));
    },
  };
}
