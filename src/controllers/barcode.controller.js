export function barcodeController({ barcodeService }) {
  return {
    show(req, res) {
      res.type('svg').set('Cache-Control', 'private, max-age=86400')
        .send(barcodeService.toSvg(req.validParams.barcode, req.validQuery.type));
    },
  };
}
