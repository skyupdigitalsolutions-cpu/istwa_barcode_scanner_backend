const PRIVATE = /^(localhost|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)$/;

// Live system: only the website's own address. On your own computer: also phones on the same Wi-Fi.
export const createOriginCheck = ({ appOrigin, env }) => (origin) => {
  if (origin === appOrigin) return true;
  if (env === 'production' || !URL.canParse(origin)) return false;
  return PRIVATE.test(new URL(origin).hostname);
};
