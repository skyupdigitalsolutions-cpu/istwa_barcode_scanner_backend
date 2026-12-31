export function settingsController({ settingsService }) {
  return {
    get: async (req, res) => res.json(await settingsService.get()),
    save: async (req, res) => res.json(await settingsService.save(req.valid, req.user)),
    setSignature: async (req, res) => res.json(await settingsService.setSignature(req.file.buffer, req.user)),
    removeLogo: async (req, res) => res.json(await settingsService.removeLogo()),
    removeSignature: async (req, res) => res.json(await settingsService.removeSignature(req.user)),
    setLogo: async (req, res) => res.json(await settingsService.setLogo(req.file.buffer)),
  };
}
