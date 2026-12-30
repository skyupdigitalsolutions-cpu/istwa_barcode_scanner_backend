export function reportController({ reportService }) {
  return { show: async (req, res) => res.json(await reportService.create(req.validQuery)) };
}
