import { toPublic } from '../services/auth.service.js';

const TWELVE_HOURS = 12 * 60 * 60 * 1000;

export function authController({ authService, passwordReset, secureCookie }) {
  const cookie = { httpOnly: true, secure: secureCookie, sameSite: 'strict', path: '/' };
  const setSession = (res, token) => res.cookie('session', token, { ...cookie, maxAge: TWELVE_HOURS });

  return {
    async login(req, res) {
      const { token, user } = await authService.login(req.valid);
      setSession(res, token).json(user);
    },
    forgotPassword(req, res) {
      passwordReset.request(req.valid.login);
      res.status(204).end();
    },
    async resetPassword(req, res) {
      await passwordReset.reset(req.valid);
      res.status(204).end();
    },
    logout(req, res) {
      res.clearCookie('session', cookie).status(204).end();
    },
    me(req, res) {
      res.json(toPublic({ _id: req.user.id, ...req.user }));
    },
    async changePassword(req, res) {
      const token = await authService.changePassword(req.user.id, req.valid);
      setSession(res, token).status(204).end();
    },
  };
}
