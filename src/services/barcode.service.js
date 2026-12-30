import bwipjs from 'bwip-js/node';

const QUIET_BARS = 10;
const HEIGHT = 36;

// Bars are drawn as solid shapes with exact widths, and the blank margins are part of the image.
// Do not add shape-rendering="crispEdges": browsers then move the bars and printed labels stop scanning.
function code128Svg(text) {
  const [{ sbs: widths }] = bwipjs.raw({ bcid: 'code128', text });
  let x = QUIET_BARS;
  let bars = '';
  widths.forEach((width, index) => {
    if (index % 2 === 0) bars += `M${x} 0h${width}v${HEIGHT}h-${width}z`;
    x += width;
  });
  const total = x + QUIET_BARS;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${HEIGHT}" preserveAspectRatio="none">`
    + `<path fill="#fff" d="M0 0h${total}v${HEIGHT}H0z"/><path fill="#000" d="${bars}"/></svg>`;
}

const qrSvg = (text, level) => bwipjs.toSVG({ bcid: 'qrcode', text, eclevel: level, scale: 1, padding: 8,
  barcolor: '000000', backgroundcolor: 'ffffff' });

export function barcodeService() {
  const types = {
    code128: code128Svg,
    qr: (text) => qrSvg(text, 'H'),
    link: (text) => qrSvg(text, 'M'),
  };
  return { toSvg: (text, type) => types[type](text) };
}
