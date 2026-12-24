// Picture processing. The array functions are pure; the canvas ones wrap them.
const dist = (d, i, c) => Math.hypot(d[i] - c[0], d[i + 1] - c[1], d[i + 2] - c[2]);
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** Most common colour around the picture's border, or null if it is mostly see-through. */
export function paperColour(d, w, h) {
  const bins = new Map(); let seen = 0, clear = 0;
  const look = (x, y) => {
    const i = (y * w + x) * 4; seen++;
    if (d[i + 3] < 128) { clear++; return; }
    const k = (d[i] >> 4) << 8 | (d[i + 1] >> 4) << 4 | d[i + 2] >> 4;
    const b = bins.get(k) || [0, 0, 0, 0];
    b[0] += d[i]; b[1] += d[i + 1]; b[2] += d[i + 2]; b[3]++; bins.set(k, b);
  };
  for (let x = 0; x < w; x++) { look(x, 0); look(x, h - 1); }
  for (let y = 0; y < h; y++) { look(0, y); look(w - 1, y); }
  if (clear > seen / 2) return null;
  const b = [...bins.values()].sort((a, c) => c[3] - a[3])[0];
  return [b[0] / b[3], b[1] / b[3], b[2] / b[3]];
}

const fader = (d, c, tol) => (i) => { d[i * 4 + 3] = Math.round(d[i * 4 + 3] * Math.min(1, Math.max(0, (dist(d, i * 4, c) - tol) / (tol * 0.4 + 10)))); };

/** Clear everything close to colour c that is joined to the starting pixels, in place. */
function flood(d, w, h, c, tol, starts) {
  const n = w * h, done = new Uint8Array(n), stack = [], fade = fader(d, c, tol);
  const visit = (i) => {
    if (done[i]) return;
    done[i] = 1;
    if (d[i * 4 + 3] < 8 || dist(d, i * 4, c) < tol) { stack.push(i); d[i * 4 + 3] = 0; } else fade(i);
  };
  starts.forEach(visit);
  while (stack.length) {
    const i = stack.pop(), x = i % w;
    if (x > 0) visit(i - 1);
    if (x < w - 1) visit(i + 1);
    if (i >= w) visit(i - w);
    if (i < n - w) visit(i + w);
  }
}

/** Make paper transparent, in place. edgesOnly keeps paper-coloured areas enclosed by the drawing. */
export function knockOutPaper(d, w, h, tol, edgesOnly) {
  const c = paperColour(d, w, h);
  if (!c || tol <= 0) return;
  if (!edgesOnly) { const fade = fader(d, c, tol); for (let i = 0; i < w * h; i++) fade(i); return; }
  const starts = [];
  for (let x = 0; x < w; x++) starts.push(x, (h - 1) * w + x);
  for (let y = 0; y < h; y++) starts.push(y * w, y * w + w - 1);
  flood(d, w, h, c, tol, starts);
}

/** Clear the area of similar colour around a clicked spot (0–1 across the picture), in place. */
export function clearSpot(d, w, h, tol, [fx, fy]) {
  const x = Math.min(w - 1, Math.max(0, Math.floor(fx * w))), y = Math.min(h - 1, Math.max(0, Math.floor(fy * h))), i = (y * w + x) * 4;
  if (d[i + 3] < 8) return; // already clear
  flood(d, w, h, [d[i], d[i + 1], d[i + 2]], tol, [y * w + x]);
}

/** Reduce to k flat colours, in place. */
export function flatten(d, k) {
  const pts = [], step = Math.max(1, Math.floor(d.length / 4 / 6000)) * 4;
  for (let i = 0; i < d.length; i += step) if (d[i + 3] > 128) pts.push([d[i], d[i + 1], d[i + 2]]);
  if (!pts.length) return;
  const d2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
  const nearest = (p, cs) => { let b = 0, bd = Infinity; for (let j = 0; j < cs.length; j++) { const q = d2(p, cs[j]); if (q < bd) { bd = q; b = j; } } return [b, bd]; };
  // Start from colours spread far apart, so small bright areas get a colour of their own.
  let cs = [pts[pts.length >> 1]];
  while (cs.length < k) { let best = pts[0], bd = -1; for (const p of pts) { const q = nearest(p, cs)[1]; if (q > bd) { bd = q; best = p; } } if (bd <= 0) break; cs.push(best); }
  for (let r = 0; r < 10; r++) {
    const sum = cs.map(() => [0, 0, 0, 0]);
    for (const p of pts) { const s = sum[nearest(p, cs)[0]]; s[0] += p[0]; s[1] += p[1]; s[2] += p[2]; s[3]++; }
    cs = cs.map((c, j) => sum[j][3] ? [0, 1, 2].map((m) => sum[j][m] / sum[j][3]) : c);
  }
  const p = [0, 0, 0];
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    p[0] = d[i]; p[1] = d[i + 1]; p[2] = d[i + 2];
    const c = cs[nearest(p, cs)[0]]; d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2];
  }
}

/** Map brightness onto dark → mid → light, in place. */
export function recolour(d, dark, mid, light) {
  const a = rgb(dark), b = rgb(mid), c = rgb(light);
  for (let i = 0; i < d.length; i += 4) {
    const l = (d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11) / 255;
    const [p, q, t] = l < 0.5 ? [a, b, l * 2] : [b, c, l * 2 - 1];
    for (let m = 0; m < 3; m++) d[i + m] = p[m] + (q[m] - p[m]) * t;
  }
}

export function canvas(w, h) { const c = document.createElement('canvas'); c.width = Math.round(w); c.height = Math.round(h); return c; }
export function clone(src) { const c = canvas(src.width, src.height); c.getContext('2d').drawImage(src, 0, 0); return c; }

const MAX = 2600, PAD = 0.12, MASK = 1000;

export async function loadPicture(blob) {
  const url = URL.createObjectURL(blob);
  try {
    const im = new Image(); im.src = url; await im.decode();
    let w = im.naturalWidth || 1200, h = im.naturalHeight || 1200;
    // SVGs have no pixels of their own, so draw them big.
    const s = blob.type.includes('svg') ? 2000 / Math.max(w, h) : Math.min(1, MAX / Math.max(w, h));
    const c = canvas(Math.max(1, w * s), Math.max(1, h * s));
    const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(im, 0, 0, c.width, c.height);
    return c;
  } finally { URL.revokeObjectURL(url); }
}

/** Masks and cut-outs cover the picture plus a margin, so outlines have room. */
export function paddedSize(pic) { const p = Math.max(pic.width, pic.height) * PAD; return [pic.width + 2 * p, pic.height + 2 * p]; }
export function newMask(pic) { const [w, h] = paddedSize(pic), s = MASK / Math.max(w, h); return canvas(w * s, h * s); }

export function process(src, p) {
  const c = canvas(src.width, src.height), g = c.getContext('2d', { willReadFrequently: true });
  // A touch of blur first stops fine hatching turning into speckle.
  const blur = p.flat ? Math.max(src.width, src.height) / 1100 : 0;
  g.filter = `saturate(${p.sat}%) contrast(${p.contrast}%)${blur ? ` blur(${blur}px)` : ''}`;
  g.drawImage(src, 0, 0); g.filter = 'none';
  if (p.paper || p.flat || p.recolor) {
    const im = g.getImageData(0, 0, c.width, c.height);
    if (p.paper) knockOutPaper(im.data, c.width, c.height, p.paper, p.edgesOnly);
    if (p.recolor) recolour(im.data, p.dark, p.mid, p.light);
    if (p.flat) flatten(im.data, p.flat);
    g.putImageData(im, 0, 0);
  }
  return clone(c);
}

/** The picture without its background, for the parts that break out of the frame. */
export function withoutBackground(done, tol, spots) {
  const c = canvas(done.width, done.height), g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(done, 0, 0);
  const im = g.getImageData(0, 0, c.width, c.height);
  knockOutPaper(im.data, c.width, c.height, tol, true);
  for (const s of spots) clearSpot(im.data, c.width, c.height, tol, s);
  g.putImageData(im, 0, 0);
  return clone(c);
}

/** Processed picture minus the rubbed-out parts, with a margin all round. */
export function cutOut(done, erase) {
  const [w, h] = paddedSize(done), art = canvas(w, h), g = art.getContext('2d');
  g.drawImage(done, (art.width - done.width) / 2, (art.height - done.height) / 2);
  if (erase) { g.globalCompositeOperation = 'destination-out'; g.drawImage(erase, 0, 0, art.width, art.height); }
  return art;
}

/** Turn a soft alpha edge into a crisp one, in place. Whatever is under half covered goes. */
export function harden(d, k) {
  for (let i = 3; i < d.length; i += 4) d[i] = Math.min(255, Math.max(0, (d[i] - 128) * k + 128));
}
/** src's shape scaled to w×h, with bumps and specks smaller than about blur px smoothed away. */
function smoothShape(src, w, h, blur) {
  const c = canvas(w, h), g = c.getContext('2d', { willReadFrequently: true });
  if (blur > 0.3) g.filter = `blur(${blur}px)`;
  g.drawImage(src, 0, 0, c.width, c.height); g.filter = 'none';
  if (blur > 0.3) { const im = g.getImageData(0, 0, c.width, c.height); harden(im.data, Math.max(1, blur * 2)); g.putImageData(im, 0, 0); }
  return c;
}

/** Just the outline round a cut-out, filled in behind it. Drawn at up to `cap` pixels, so painting can use a quick one. */
export function outlineOf(art, p, cap = 2200) {
  const s = Math.min(1, cap / Math.max(art.width, art.height)), w = art.width * s, h = art.height * s;
  const unit = Math.max(w, h) / (1 + 2 * PAD) / 1000, r = p.cutW * unit;
  const shape = smoothShape(art, w, h, p.smooth * 0.5 * unit), fat = canvas(w, h), f = fat.getContext('2d');
  for (let i = 0; i < 36; i++) { const a = i / 36 * Math.PI * 2; f.drawImage(shape, Math.cos(a) * r, Math.sin(a) * r); }
  f.drawImage(shape, 0, 0);
  const out = clone(smoothShape(fat, w, h, p.smooth * 0.9 * unit)), o = out.getContext('2d');
  o.globalCompositeOperation = 'source-in'; o.fillStyle = p.cutC; o.fillRect(0, 0, out.width, out.height);
  return out;
}

/** Trim scan specks and ragged pixels off a cut-out's edge. */
export function tidyEdge(art, smooth) {
  const blur = smooth * 0.35 * Math.max(art.width, art.height) / 1000;
  return blur > 0.3 ? keepMasked(art, smoothShape(art, art.width, art.height, blur)) : art;
}

export function keepMasked(art, mask) {
  const c = clone(art), g = c.getContext('2d');
  g.globalCompositeOperation = 'destination-in'; g.drawImage(mask, 0, 0, c.width, c.height);
  return c;
}
