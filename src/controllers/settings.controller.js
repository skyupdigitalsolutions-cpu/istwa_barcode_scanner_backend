export function settingsController({ settingsService }) {
  return {
    get: async (req, res) => res.json(await settingsService.get()),
    save: async (req, res) => res.json(await settingsService.save(req.valid, req.user)),
    setSignature: async (req, res) => res.json(await settingsService.setSignature(req.file.buffer, req.user)),
    setLogo: async (req, res) => res.json(await settingsService.setLogo(req.file.buffer)),
  };
}
