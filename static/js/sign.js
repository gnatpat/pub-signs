// The sign is drawn in units: 1000 wide, and tall enough to match ISO paper.
export const W = 1000, H = 1414;

export const FONTS = [
  ['holtwood-one-sc', 'Holtwood', 400], ['bevan', 'Bevan', 400],
  ['goudy-bookletter-1911', 'Goudy', 400], ['libre-caslon-text', 'Caslon', 700],
  ['cinzel', 'Cinzel', 800], ['vollkorn-sc', 'Vollkorn', 900],
  ['playfair-display-sc', 'Playfair', 900], ['abril-fatface', 'Abril', 400],
  ['young-serif', 'Young Serif', 400], ['alfa-slab-one', 'Alfa Slab', 400],
  ['im-fell-double-pica-sc', 'Fell', 400], ['berkshire-swash', 'Berkshire (script)', 400],
];

const text = (o) => ({
  text: '', font: 'holtwood-one-sc', size: 90, color: '#e8c87a', x: 500, y: 100, spacing: 2,
  outlineW: 0, outlineC: '#1a1210', shadow: 'none', shadowC: '#b3261e', dx: 7, dy: 7, ...o,
});

export function newSign() {
  return {
    board: { shape: 'rect', color: '#14201b', edgeW: 26, edgeC: '#2a1712' },
    line: { on: false, w: 4, inset: 18, color: '#d9b45f' },
    band: { on: false, h: 170, color: '#a31f1c' },
    frame: { shape: 'rect', top: 200, bottom: 1140, side: 85, w: 6, color: '#b3261e', fill: 'gradient', c1: '#5f9fd0', c2: '#e9efe2' },
    backdrop: { x: 500, y: 670, w: 830, rot: 0, flip: false }, // an optional second picture behind the first
    pic: { x: 500, y: 670, w: 800, rot: 0, flip: false, paper: 0, edgesOnly: true, flat: 0, sat: 100, contrast: 100,
      recolor: false, dark: '#1b1512', mid: '#a8642f', light: '#f3dfae', cutW: 0, cutC: '#fff8e6', cutIn: false, smooth: 4, escape: 'paint',
      // Background left out of the broken-out parts: strength, and spots clicked by hand (0–1 across the picture).
      skip: 45, spots: [] },
    words: {
      top: text({ text: 'Tinsel & Sons', size: 84, y: 118 }),
      name: text({ text: 'The Plum\nPudding', size: 112, y: 1262, color: '#efe6d2', shadow: 'drop' }),
      extra: text({ text: '', font: 'berkshire-swash', size: 60, y: 1175, color: '#efe6d2', back: 'none', place: 'left' }), // back: none, panel, arch or plaque
    },
  };
}

/** base with patch laid over it, however deep. Neither is changed. */
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
export function merge(base, patch) {
  const out = { ...base };
  for (const k in patch) out[k] = isObj(patch[k]) && isObj(base[k]) ? merge(base[k], patch[k]) : patch[k];
  return out;
}

// Styles set the look only. Words and the picture's own adjustments stay put.
export const STYLES = {
  'Old oak': {},
  'Red brewery': {
    board: { color: '#a31f1c', edgeW: 0 }, frame: { shape: 'circle', top: 215, bottom: 1130, side: 45, w: 0, fill: 'flat', c1: '#1d4590' },
    words: { top: { color: '#fbf3df', size: 100 }, name: { color: '#fbf3df', shadow: 'none' }, extra: { color: '#fbf3df' } },
  },
  'Red band': {
    board: { color: '#0d1626', edgeW: 0 }, band: { on: true, h: 175, color: '#a31f1c' },
    frame: { top: 175, bottom: 1130, side: 0, w: 0, fill: 'flat', c1: '#f6f0e2' },
    words: { top: { color: '#fbf3df', y: 92 }, name: { font: 'bevan', color: '#dfb866', shadow: 'none' } },
  },
  'Sunburst': {
    board: { color: '#0c0908', edgeW: 40, edgeC: '#17100e' }, line: { on: true, inset: 10, color: '#a5281d', w: 5 },
    frame: { top: 210, bottom: 1130, side: 80, w: 5, color: '#c9983f', fill: 'rays', c1: '#f6dc84', c2: '#fbf0c4' },
    words: { top: { font: 'cinzel', color: '#dfb866' }, name: { font: 'vollkorn-sc', color: '#eadfca', size: 104, y: 1246, shadow: 'drop' } },
  },
  'Arched inn': {
    board: { shape: 'arch', color: '#39401f', edgeW: 30, edgeC: '#4a3024' }, line: { on: true, inset: 34, color: '#b3261e', w: 5 },
    frame: { shape: 'circle', top: 250, bottom: 1000, side: 130, w: 7, color: '#b3261e', fill: 'gradient', c1: '#3c50b5', c2: '#d6dcf4' },
    words: { top: { size: 62, y: 190, color: '#d8d08a' }, name: { font: 'vollkorn-sc', size: 150, y: 1185, color: '#d8d08a', shadow: 'drop', shadowC: '#0d120c' }, extra: { y: 1040, color: '#d8d08a' } },
  },
  'Black & gold': {
    board: { color: '#0b0c12', edgeW: 58, edgeC: '#553019' }, line: { on: false },
    frame: { top: 240, bottom: 1090, side: 110, w: 4, color: '#d9b45f', fill: 'flat', c1: '#0a0f1c' },
    words: { top: { font: 'goudy-bookletter-1911', size: 120, y: 150, color: '#ecd08a' }, name: { font: 'goudy-bookletter-1911', size: 104, y: 1220, color: '#ecd08a', shadow: 'none' }, extra: { y: 1120 } },
  },
  'White card': {
    board: { color: '#f1efe8', edgeW: 24, edgeC: '#1b1210' }, line: { on: true, inset: 22, color: '#1b1210', w: 3 },
    frame: { top: 190, bottom: 1130, side: 85, w: 3, color: '#1b1210', fill: 'gradient', c1: '#0e1c4d', c2: '#3a67b8' },
    words: { top: { font: 'libre-caslon-text', color: '#16120f' }, name: { font: 'bevan', color: '#16120f', shadow: 'drop', shadowC: '#a9a494' }, extra: { color: '#16120f' } },
  },
};

export function applyStyle(sign, key) {
  const b = newSign(), s = merge(b, STYLES[key]);
  for (const k of ['top', 'name', 'extra']) s.words[k].text = sign.words[k].text;
  Object.assign(s.words.extra, { back: sign.words.extra.back, place: sign.words.extra.place });
  if (s.words.extra.back !== 'none' && s.words.extra.place === 'free') Object.assign(s.words.extra, { x: sign.words.extra.x, y: sign.words.extra.y });
  return { ...s, pic: sign.pic, backdrop: sign.backdrop };
}
