const HEARTBEAT = 20000;

export function phoneScannerController({ phoneScanner, barcodeService }) {
  return {
    pair(req, res) {
      const { id, link, code } = phoneScanner.pair(req.valid.address, req.user.id);
      res.status(201).json({ id, link, code, qr: barcodeService.toSvg(link, 'link') });
    },
    listen(req, res) {
      const send = ({ id, type, data }) => res.write(`${id ? `id: ${id}\n` : ''}event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
      const start = () => res.status(200).set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
      let started = false;
      const lastId = Number(req.get('last-event-id') ?? req.query.after) || 0;
      const stop = phoneScanner.listen(req.validParams.id, req.user.id, lastId, (event) => {
        if (!started) start();
        started = true;
        send(event);
      });
      const timer = setInterval(() => res.write(': still here\n\n'), HEARTBEAT);
      res.on('close', () => {
        clearInterval(timer);
        stop();
      });
    },
    disconnect(req, res) {
      phoneScanner.disconnect(req.validParams.id, req.user.id);
      res.status(204).end();
    },
    join: (req, res) => res.json(phoneScanner.join(req.valid.code)),
    scan: async (req, res) => res.json(await phoneScanner.scan(req.get('x-phone-token'), req.valid)),
  };
}
