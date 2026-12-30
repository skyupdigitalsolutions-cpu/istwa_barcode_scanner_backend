export function userController({ userService }) {
  return {
    list: async (req, res) => res.json(await userService.list()),
    create: async (req, res) => res.status(201).json(await userService.create(req.valid)),
    update: async (req, res) => res.json(await userService.update(req.validParams.id, req.valid)),
  };
}
