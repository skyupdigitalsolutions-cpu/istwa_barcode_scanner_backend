import jwt from 'jsonwebtoken';

const OPTIONS = { algorithm: 'HS256', issuer: 'istwa-saree', expiresIn: '12h' };

export const createTokens = (secret) => ({
  sign: (user) => jwt.sign({ version: user.token_version }, secret,
    { ...OPTIONS, subject: String(user._id) }),
  verify(token) {
    try {
      return jwt.verify(token, secret, { algorithms: ['HS256'], issuer: OPTIONS.issuer });
    } catch {
      return null;
    }
  },
});
