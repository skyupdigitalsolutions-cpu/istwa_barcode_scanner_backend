export function photoController({ photos }) {
  return {
    // Reached only when no file has this name.
    async get(req, res, next) {
      const picture = await photos.findInDatabase(req.params.key);
      if (!picture) return next();
      return res.set({ 'Content-Type': 'image/webp', 'Cache-Control': 'private, max-age=2592000, immutable' }).send(picture);
    },
  };
}
