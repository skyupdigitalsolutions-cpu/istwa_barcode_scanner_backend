import { fabricCode, KNOWN_FABRICS } from '#shared';

// Only words that are clearly a fabric. "Pattu" is silk in Kannada, Tamil and Telugu.
const NAME_WORDS = [...KNOWN_FABRICS, 'polyester', 'viscose', 'rayon', 'muslin', 'velvet', 'satin', 'pattu'];
const SAME = { pattu: 'silk' };
// The first four digits of an HSN code say what a woven fabric is made of.
const HSN_FABRICS = { 5007: 'Silk', 5208: 'Cotton', 5209: 'Cotton', 5210: 'Cotton', 5211: 'Cotton', 5212: 'Cotton', 5309: 'Linen', 5407: 'Polyester', 5408: 'Viscose' };

const capital = (word) => word[0].toUpperCase() + word.slice(1);

export function fabricInName(name) {
  const word = NAME_WORDS.find((known) => name.toLowerCase().includes(known));
  return word ? capital(SAME[word] ?? word) : '';
}

// What the shop chose most often for this HSN code. Names that say the fabric are left out: they were no choice.
function chosenBefore(hsn, earlier) {
  const counts = new Map();
  for (const saree of earlier) {
    if (saree.hsn !== hsn || !fabricCode(saree.fabric) || fabricInName(saree.name)) continue;
    counts.set(saree.fabric, (counts.get(saree.fabric) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
}

// The surest source comes first. "from" lets the screen say what must be checked.
export function guessFabric({ name, fabric, hsn }, earlier) {
  if (fabricCode(fabric)) return { fabric, fabric_from: 'receipt' };
  const sources = [['name', fabricInName(name)], ['before', hsn && chosenBefore(hsn, earlier)], ['hsn', HSN_FABRICS[hsn.slice(0, 4)]]];
  const [from, found] = sources.find(([, value]) => value) ?? [null, ''];
  return { fabric: found, fabric_from: from };
}
