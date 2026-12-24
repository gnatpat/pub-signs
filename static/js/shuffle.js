// Random looks. Colours come in hand-picked sets; everything is then checked so the words stay readable.
import { H, merge } from './sign.js';

// board, wooden edge, pub name, brewery, border and shadow, behind the picture (two), band
const SETS = [
  ['#14201b', '#2a1712', '#efe6d2', '#e8c87a', '#b3261e', '#5f9fd0', '#e9efe2', '#a31f1c'], // bottle green
  ['#a31f1c', '#3a0f0d', '#fbf3df', '#fbf3df', '#12100f', '#1d4590', '#c9dcec', '#14201b'], // brewery red
  ['#0d1626', '#2b1a12', '#dfb866', '#fbf3df', '#a31f1c', '#f6f0e2', '#dfe7ea', '#a31f1c'], // navy
  ['#3d0f16', '#1c0b0c', '#f0dcae', '#d9a94f', '#0f0809', '#e7c98a', '#f7ecd0', '#14201b'], // burgundy
  ['#39401f', '#4a3024', '#ece3a8', '#d8d08a', '#0d120c', '#3c50b5', '#d6dcf4', '#5a1a17'], // olive
  ['#0b0c12', '#553019', '#ecd08a', '#ecd08a', '#a5281d', '#0a2a4a', '#3a6a9a', '#7a1b1b'], // black and gold
  ['#f1efe8', '#1b1210', '#16120f', '#16120f', '#a31f1c', '#0e1c4d', '#3a67b8', '#a31f1c'], // white card
  ['#12403f', '#1f1410', '#f6e7c6', '#e9b44c', '#0a1f1f', '#e9b44c', '#f8e6b4', '#8a2b1d'], // teal
  ['#e3b44a', '#3a2113', '#2a1410', '#6d1713', '#fbf3df', '#7fb2c9', '#eef3e4', '#6d1713'], // mustard
  ['#1f2f5c', '#33211a', '#fbf3df', '#f0c75e', '#b3261e', '#f0c75e', '#fbeebf', '#b3261e'], // royal blue
  ['#4a2a17', '#24130b', '#f5e3bd', '#e7a94b', '#160b06', '#9fc3b8', '#eef0dc', '#1c3b2c'], // oak brown
  ['#e9dfc6', '#4a2a17', '#1c3b2c', '#8a1f1a', '#c79a45', '#2f6b57', '#a9cbb0', '#1c3b2c'], // cream and green
];
const FACES = ['holtwood-one-sc', 'bevan', 'goudy-bookletter-1911', 'libre-caslon-text', 'cinzel', 'vollkorn-sc', 'playfair-display-sc', 'abril-fatface', 'young-serif', 'alfa-slab-one', 'im-fell-double-pica-sc'];

const lum = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((t, v, i) => t + v * [0.2126, 0.7152, 0.0722][i], 0);
export const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const readable = (c, on) => (contrast(c, on) >= 3.5 ? c : contrast('#fbf3df', on) > contrast('#16120f', on) ? '#fbf3df' : '#16120f');

/** what: any of 'colours', 'shapes', 'lettering'. Returns a new sign with the same words and picture. */
export function shuffle(sign, what, random = Math.random) {
  const pick = (list) => list[Math.floor(random() * list.length)], chance = (p) => random() < p, between = (a, b) => Math.round(a + random() * (b - a));
  let s = merge(sign, {}); const f = sign.frame;

  if (what.includes('colours')) {
    const [board, edge, name, top, accent, c1, c2, band] = pick(SETS.filter((x) => x[0] !== sign.board.color));
    const border = contrast(accent, board) > 1.4 ? accent : top;
    s = merge(s, {
      board: { color: board, edgeC: edge }, band: { color: band }, line: { color: pick([border, top]) }, frame: { color: border, c1, c2 },
      words: { top: { color: top, shadowC: accent, outlineC: edge }, name: { color: name, shadowC: accent, outlineC: edge }, extra: { color: name, shadowC: accent, outlineC: edge } },
    });
    // A picture outline that matched the frame keeps matching it.
    if (sign.pic.cutC.toLowerCase() === f.color.toLowerCase()) s.pic = { ...s.pic, cutC: border };
  }

  if (what.includes('shapes')) {
    // An arched board needs headroom for the brewery's name.
    const arch = f.top >= 200 && chance(0.25), edge = arch ? between(20, 30) : pick([0, 24, 30, 40, 55]);
    const lined = chance(0.45) && f.top >= 240 - (arch ? 0 : 60);
    s = merge(s, {
      board: { shape: arch ? 'arch' : 'rect', edgeW: edge }, line: { on: lined, w: between(3, 6), inset: edge ? between(10, 18) : between(24, 34) },
      band: { on: !arch && !lined && f.top >= 140 && chance(0.3), h: Math.max(60, Math.min(400, f.top)) },
      frame: { shape: pick(['rect', 'rect', 'arch', 'circle', 'oval']), w: pick([0, 4, 6, 8, 12]), fill: pick(['flat', 'gradient', 'gradient', 'rays']) },
    });
  }

  if (what.includes('lettering')) {
    const face = pick(FACES.filter((x) => x !== sign.words.name.font)), other = chance(0.5) ? face : pick(FACES), shadow = pick(['none', 'drop', 'drop', 'block']), far = between(4, 9);
    s = merge(s, { words: {
      name: { font: face, size: between(105, 150), spacing: between(0, 5), shadow, dx: chance(0.25) ? -far : far, dy: far, outlineW: chance(0.25) ? 3 : 0 },
      top: { font: other, size: between(75, 115), spacing: between(0, 8), shadow: chance(0.3) ? 'drop' : 'none', dx: 5, dy: 5, outlineW: 0 },
      extra: { font: chance(0.6) ? 'berkshire-swash' : face },
    } });
  }

  // Fit the words to the space above and below the frame, unless they have been dragged onto the picture.
  const { top, name, extra } = s.words, arched = s.board.shape === 'arch', inside = s.board.edgeW + (s.line.on ? s.line.inset + s.line.w : 0);
  const lines = (t) => Math.max(1, t.text.split('\n').filter((l) => l.trim()).length);
  const fit = (t, a, b) => { t.size = Math.max(24, Math.min(t.size, Math.round((b - a) * 0.84 / lines(t)))); t.y = Math.round((a + b) / 2); };
  if (what.some((k) => k !== 'colours')) {
    if (sign.words.top.y < f.top) fit(top, arched ? 118 + inside * 0.4 : s.band.on ? s.board.edgeW : inside, f.top);
    if (sign.words.name.y > f.bottom) fit(name, f.bottom, H - inside);
  }
  top.color = readable(top.color, s.band.on ? s.band.color : s.board.color);
  name.color = readable(name.color, s.board.color); extra.color = readable(extra.color, s.board.color);
  // A shadow the same shade as its letters just blurs them.
  for (const t of [top, name, extra]) if (contrast(t.shadowC, t.color) < 1.8) t.shadowC = contrast('#12100f', t.color) > 3 ? '#12100f' : '#b9a67c';
  return s;
}
