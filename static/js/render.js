import { W, H, FONTS } from './sign.js';

const weight = Object.fromEntries(FONTS.map(([id, , w]) => [id, w]));

function boardPath(g, shape, i, add) {
  if (!add) g.beginPath();
  if (shape !== 'arch') { g.rect(i, i, W - 2 * i, H - 2 * i); return; }
  const shoulder = 135, inX = 105, rise = 135;
  const half = W / 2 - inX, r = (half * half + rise * rise) / (2 * rise), cy = r; // circle through the arch's top and shoulders
  const x = inX + i, rr = r - i, y = cy - Math.sqrt(rr * rr - (W / 2 - x) ** 2);
  g.moveTo(i, H - i); g.lineTo(i, shoulder + i); g.lineTo(x, shoulder + i); g.lineTo(x, y);
  g.arc(W / 2, cy, rr, Math.atan2(y - cy, x - W / 2), Math.atan2(y - cy, W / 2 - x));
  g.lineTo(W - x, shoulder + i); g.lineTo(W - i, shoulder + i); g.lineTo(W - i, H - i); g.closePath();
}

export function frameBox(s) {
  const e = s.board.edgeW, x = Math.max(e, s.frame.side), y = Math.max(e, s.frame.top);
  const b = Math.min(H - e, s.frame.bottom);
  return { x, y, w: Math.max(10, W - 2 * x), h: Math.max(10, b - y) };
}

function framePath(g, shape, { x, y, w, h }, add) {
  if (!add) g.beginPath();
  const cx = x + w / 2, cy = y + h / 2;
  if (shape === 'circle') g.arc(cx, cy, Math.min(w, h) / 2, 0, Math.PI * 2);
  else if (shape === 'oval') g.ellipse(cx, cy, w / 2, h / 2, 0, 0, Math.PI * 2);
  else if (shape === 'arch') {
    const ry = Math.min(w / 2, h);
    g.moveTo(x, y + h); g.lineTo(x, y + ry); g.ellipse(cx, y + ry, w / 2, ry, 0, Math.PI, Math.PI * 2); g.lineTo(x + w, y + h); g.closePath();
  } else g.rect(x, y, w, h);
}

function edge(g, b) {
  g.save(); boardPath(g, b.shape, 0); boardPath(g, b.shape, b.edgeW, true); g.clip('evenodd'); // just the ring
  g.fillStyle = b.edgeC; g.fillRect(0, 0, W, H);
  // Mitred light and shade so the edge reads as a moulding.
  const e = b.edgeW, tone = (c, pts) => { g.fillStyle = c; g.beginPath(); pts.forEach((p) => g.lineTo(...p)); g.fill(); };
  if (b.shape === 'rect') {
    tone('rgba(255,255,255,.13)', [[0, 0], [W, 0], [W - e, e], [e, e]]);
    tone('rgba(255,255,255,.06)', [[0, 0], [e, e], [e, H - e], [0, H]]);
    tone('rgba(0,0,0,.18)', [[W, 0], [W, H], [W - e, H - e], [W - e, e]]);
    tone('rgba(0,0,0,.3)', [[0, H], [e, H - e], [W - e, H - e], [W, H]]);
  }
  boardPath(g, b.shape, e * 0.72); g.lineWidth = Math.max(1.5, e * 0.09); g.strokeStyle = 'rgba(0,0,0,.4)'; g.stroke();
  boardPath(g, b.shape, e * 0.3); g.strokeStyle = 'rgba(255,255,255,.14)'; g.stroke();
  g.restore();
}

function backdrop(g, f, box) {
  if (f.fill === 'gradient') { const l = g.createLinearGradient(0, box.y, 0, box.y + box.h); l.addColorStop(0, f.c1); l.addColorStop(1, f.c2); g.fillStyle = l; } else g.fillStyle = f.c1;
  g.fillRect(box.x, box.y, box.w, box.h);
  if (f.fill !== 'rays') return;
  const cx = box.x + box.w / 2, cy = box.y + box.h * 0.48, n = 14, R = 2000;
  g.fillStyle = f.c2;
  for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; g.beginPath(); g.moveTo(cx, cy); g.arc(cx, cy, R, a, a + Math.PI / n); g.fill(); }
}

export function fontOf(t, size = t.size) { return `${weight[t.font] || 400} ${size}px "${t.font}", serif`; }

/** Fit the words to the width available: their lines, final size and box. Leaves g set to the right font. */
function layout(g, t, maxW) {
  const lines = t.text.split('\n').filter((l) => l.trim());
  if (!lines.length) return null;
  const set = (size) => { g.font = fontOf(t, size); g.letterSpacing = `${t.spacing * size / 100}px`; };
  let size = t.size; set(size);
  const widest = Math.max(...lines.map((l) => g.measureText(l).width));
  if (widest > maxW) { size *= maxW / widest; set(size); }
  const w = Math.min(maxW, widest), h = size * 1.02 * lines.length;
  return { lines, size, x: t.x - w / 2, y: t.y - h / 2, w, h };
}

const wordsWidth = (s) => W - 2 * (s.board.edgeW + (s.line.on ? s.line.inset : 0) + 22);

/** Backed words sit in their chosen place against the frame, unless they were dragged somewhere else. */
export function settle(g, s) {
  const t = s.words.extra;
  if (t.back === 'none' || t.place === 'free') return;
  const l = layout(g, t, wordsWidth(s)); if (!l) return;
  const b = frameBox(s), px = l.size * 0.45, py = l.size * 0.2, gap = t.back === 'plaque' ? 24 : 0;
  // Circles have no corners to sit in; an arch needs room for its curve.
  const side = t.back === 'arch' ? archHalf(l) : l.w / 2 + px, round = s.frame.shape === 'circle' || s.frame.shape === 'oval';
  t.x = Math.round(t.place === 'middle' || round ? b.x + b.w / 2 : t.place === 'left' ? b.x + side + gap : b.x + b.w - side - gap);
  t.y = Math.round(b.y + b.h - l.h / 2 - py - gap);
}
const archHalf = (l) => (l.w / 2 + l.size * 0.2) * 1.55;

/** The shape behind the extra words: board-coloured, edged like the frame, and joined to its nearest edge. */
function backing(g, s, t, l) {
  const b = frameBox(s), f = s.frame, px = l.size * 0.45, py = l.size * 0.2, w = f.w;
  let x0 = l.x - px, x1 = l.x + l.w + px, y0 = l.y - py, y1 = l.y + l.h + py;
  g.save();
  boardPath(g, s.board.shape, s.board.edgeW); g.clip();
  g.fillStyle = s.board.color; g.strokeStyle = f.color; g.lineWidth = w; g.lineJoin = 'miter';
  if (t.back === 'plaque') { g.fillRect(x0, y0, x1 - x0, y1 - y0); if (w) g.strokeRect(x0, y0, x1 - x0, y1 - y0); g.restore(); return; }
  if (y0 >= b.y + b.h || y1 <= b.y) { g.restore(); return; } // dragged clear of the picture
  const down = l.y + l.h / 2 > b.y + b.h / 2, base = down ? b.y + b.h : b.y, over = w / 2 + 2, far = base + (down ? over : -over);
  const tip = down ? y0 : y1, outline = () => {
    if (t.back === 'arch') {
      // Straight sides up to the words, then a curve that clears their corners.
      const a = archHalf(l), spring = down ? Math.min(base, l.y + l.h) : Math.max(base, l.y), rise = Math.abs(spring - (down ? l.y : l.y + l.h)) * 1.32;
      g.moveTo(t.x - a, far); g.lineTo(t.x - a, spring); g.ellipse(t.x, spring, a, rise, 0, Math.PI, down ? Math.PI * 2 : 0, !down); g.lineTo(t.x + a, far);
      return;
    }
    // Near a corner the panel runs right into it, leaving a stepped frame.
    const left = x0 - b.x < 45, right = b.x + b.w - x1 < 45;
    if (left) x0 = b.x - over; if (right) x1 = b.x + b.w + over;
    g.moveTo(x0, far); g.lineTo(x0, tip); g.lineTo(x1, tip); g.lineTo(x1, far);
  };
  g.beginPath(); outline(); g.closePath(); g.fill();
  if (w) {
    // Edge it only where it crosses the picture; the frame's own border is hidden underneath.
    g.save(); framePath(g, f.shape, b); g.clip(); g.beginPath(); outline(); g.stroke(); g.restore();
    // Square off the joins, which the clip leaves half a border short.
    if (f.shape === 'rect' && t.back === 'panel') { const h = w / 2; g.fillStyle = f.color; if (x0 < b.x) g.fillRect(b.x - h, tip - h, w, w); else g.fillRect(x0 - h, down ? base - h : base - h, w, w); if (x1 > b.x + b.w) g.fillRect(b.x + b.w - h, tip - h, w, w); else g.fillRect(x1 - h, base - h, w, w); }
  }
  g.restore();
}

function words(g, t, l) {
  if (!l) return null;
  const { lines, size } = l; g.font = fontOf(t, size); g.letterSpacing = `${t.spacing * size / 100}px`;
  g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.lineJoin = 'round';
  const lh = size * 1.02, trail = t.spacing * size / 200, k = size / 100, ow = t.outlineW * k;
  const each = (fn) => lines.forEach((l, i) => fn(l, t.x + trail, t.y + (i - (lines.length - 1) / 2) * lh + size * 0.36));
  const stamp = (dx, dy) => each((l, x, y) => { if (ow) g.strokeText(l, x + dx, y + dy); g.fillText(l, x + dx, y + dy); });
  g.lineWidth = ow * 2;
  if (t.shadow !== 'none') {
    g.fillStyle = g.strokeStyle = t.shadowC;
    const dx = t.dx * k, dy = t.dy * k, n = t.shadow === 'block' ? Math.max(1, Math.ceil(Math.hypot(dx, dy) / 0.8)) : 1;
    for (let i = n; i > 0; i--) stamp(dx * i / n, dy * i / n);
  }
  if (ow) { g.strokeStyle = t.outlineC; each((l, x, y) => g.strokeText(l, x, y)); }
  g.fillStyle = t.color; each((l, x, y) => g.fillText(l, x, y));
  g.letterSpacing = '0px';
  return l;
}

/** Draw a layer that covers the picture plus its margin. size: that area in picture pixels, whatever the layer's own resolution. */
export function drawArt(g, p, art, { picW, size: [w, h] }) {
  const s = p.w / picW;
  g.save(); g.translate(p.x, p.y); g.rotate(p.rot * Math.PI / 180); g.scale(p.flip ? -s : s, s);
  g.imageSmoothingQuality = 'high'; g.drawImage(art, -w / 2, -h / 2, w, h); g.restore();
}

/** Draw the sign into a W×H space already set up on g. layers: {art, free: art without its background, out: the painted parts of free, edgeIn / edgeOut: outlines behind art and behind what breaks out, picW, size, backdrop: the picture behind}. Returns the words' boxes. */
export function render(g, s, layers, opts = {}) {
  const b = s.board, box = frameBox(s), art = layers && layers.art;
  g.save(); boardPath(g, b.shape, 0); g.clip();
  g.fillStyle = b.color; g.fillRect(0, 0, W, H);
  if (s.band.on) { g.fillStyle = s.band.color; g.fillRect(0, 0, W, s.band.h); }
  g.save(); framePath(g, s.frame.shape, box); g.clip();
  backdrop(g, s.frame, box);
  const back = layers && layers.backdrop;
  if (back) drawArt(g, s.backdrop, back, { picW: back.width, size: [back.width, back.height] });
  if (art && layers.edgeIn) drawArt(g, s.pic, layers.edgeIn, layers);
  if (art) drawArt(g, s.pic, art, layers);
  g.restore();
  if (s.frame.w) { framePath(g, s.frame.shape, box); g.lineWidth = s.frame.w; g.strokeStyle = s.frame.color; g.stroke(); }
  if (s.line.on) { boardPath(g, b.shape, b.edgeW + s.line.inset); g.lineWidth = s.line.w; g.strokeStyle = s.line.color; g.stroke(); }
  if (b.edgeW) edge(g, b);
  if (art && opts.ghost) { g.globalAlpha = 0.35; drawArt(g, s.pic, opts.ghost, layers); g.globalAlpha = 1; }
  if (art && s.pic.escape !== 'none') { const o = s.pic.escape === 'all' ? layers.free : layers.out; 
    if (o && layers.edgeOut) {
      // The outline stops at the frame; only the picture itself crosses it.
      g.save(); g.beginPath(); g.rect(-W, -H, 3 * W, 3 * H); framePath(g, s.frame.shape, box, true); g.clip('evenodd');
      drawArt(g, s.pic, layers.edgeOut, layers); g.restore();
    }
    if (o) drawArt(g, s.pic, o, layers);
  }
  if (art && opts.marks) { g.globalAlpha = 0.5; drawArt(g, s.pic, opts.marks, layers); g.globalAlpha = 1; }
  const boxes = {};
  for (const k of ['top', 'name', 'extra']) {
    const t = s.words[k], l = layout(g, t, wordsWidth(s));
    if (l && k === 'extra' && t.back !== 'none') backing(g, s, t, l);
    boxes[k] = words(g, t, l);
  }
  g.restore();
  return boxes;
}

/** Colour running `by` units past a shaped board's whole outline, so it can be cut out by hand without white slivers. */
export function drawBleed(g, s, by) {
  const b = s.board, ring = (color) => { g.fillStyle = g.strokeStyle = color; g.lineWidth = by * 2; g.lineJoin = 'miter'; boardPath(g, b.shape, 0); g.fill(); g.stroke(); };
  ring(b.edgeW ? b.edgeC : b.color);
  if (!b.edgeW && s.band.on) { g.save(); g.beginPath(); g.rect(-by, -by, W + 2 * by, s.band.h + by); g.clip(); ring(s.band.color); g.restore(); }
}

export function renderToCanvas(s, layers, width, bg) {
  const c = document.createElement('canvas'); c.width = Math.round(width); c.height = Math.round(width * H / W);
  const g = c.getContext('2d'); if (bg) { g.fillStyle = bg; g.fillRect(0, 0, c.width, c.height); }
  g.scale(c.width / W, c.height / H); render(g, s, layers); return c;
}
