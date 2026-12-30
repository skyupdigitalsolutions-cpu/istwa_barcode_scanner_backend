import { AppError } from '../utils/AppError.js';

export const requireAuth = ({ tokens, users }) => async (req, res, next) => {
  const session = tokens.verify(req.cookies.session);
  const user = session && (await users.findActiveById(session.sub));
  if (!user || user.token_version !== session.version) {
    throw new AppError(401, 'LOGIN_REQUIRED', 'Please log in');
  }
  req.user = { id: user._id, name: user.name, login: user.login, role: user.role };
  next();
};
