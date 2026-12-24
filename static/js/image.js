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

/**
 * What colour the background is at each point, starting from colour c at the given pixels. Works on small
 * averaged cells, which hides grain, and lets the colour drift gradually, so faded or stained paper still counts.
 */
function backgroundField(d, w, h, c, tol, starts) {
  const s = Math.max(1, Math.ceil(Math.max(w, h) / 160)), gw = Math.ceil(w / s), gh = Math.ceil(h / s), n = gw * gh;
  const cell = new Float32Array(n * 3), count = new Uint32Array(n), ref = new Float32Array(n * 3), got = new Uint8Array(n);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4; if (d[i + 3] < 128) continue;
    const g = Math.floor(y / s) * gw + Math.floor(x / s); count[g]++;
    for (let m = 0; m < 3; m++) cell[g * 3 + m] += d[i + m];
  }
  for (let g = 0; g < n; g++) for (let m = 0; m < 3; m++) cell[g * 3 + m] = count[g] ? cell[g * 3 + m] / count[g] : c[m];
  const far = (g, r, o) => Math.hypot(cell[g * 3] - r[o], cell[g * 3 + 1] - r[o + 1], cell[g * 3 + 2] - r[o + 2]);
  const queue = [];
  for (const p of starts) {
    const g = Math.floor(Math.floor(p / w) / s) * gw + Math.floor((p % w) / s);
    if (!got[g] && far(g, c, 0) < tol) { got[g] = 1; queue.push(g); for (let m = 0; m < 3; m++) ref[g * 3 + m] = (c[m] + cell[g * 3 + m]) / 2; }
  }
  if (!queue.length) return () => c;
  const next = (g, fn) => { const x = g % gw; if (x) fn(g - 1); if (x < gw - 1) fn(g + 1); if (g >= gw) fn(g - gw); if (g < n - gw) fn(g + gw); };
  for (let q = 0; q < queue.length; q++) next(queue[q], (g) => {
    const o = queue[q] * 3;
    if (got[g] || far(g, ref, o) > tol * 0.5 + 4 || far(g, c, 0) > tol + 50) return;
    got[g] = 1; queue.push(g); for (let m = 0; m < 3; m++) ref[g * 3 + m] = ref[o + m] * 0.7 + cell[g * 3 + m] * 0.3;
  });
  // Everywhere else, borrow from the nearest background.
  for (let q = 0; q < queue.length; q++) next(queue[q], (g) => { if (got[g]) return; got[g] = 1; queue.push(g); for (let m = 0; m < 3; m++) ref[g * 3 + m] = ref[queue[q] * 3 + m]; });
  const at = [0, 0, 0];
  return (i) => {
    const fx = Math.min(gw - 1, Math.max(0, ((i % w) + 0.5) / s - 0.5)), fy = Math.min(gh - 1, Math.max(0, (Math.floor(i / w) + 0.5) / s - 0.5));
    const x = Math.floor(fx), y = Math.floor(fy), u = fx - x, v = fy - y, a = (y * gw + x) * 3, r = x < gw - 1 ? 3 : 0, b = y < gh - 1 ? gw * 3 : 0;
    for (let m = 0; m < 3; m++) at[m] = (ref[a + m] * (1 - u) + ref[a + r + m] * u) * (1 - v) + (ref[a + b + m] * (1 - u) + ref[a + b + r + m] * u) * v;
    return at;
  };
}

/** How far pixel i is from the background there. Lone specks are judged by their neighbours. */
function distances(d, w, h, field) {
  return (i) => {
    const c = field(i), own = dist(d, i * 4, c); if (own < 12) return own;
    const x = i % w, y = Math.floor(i / w), avg = [0, 0, 0]; let n = 0;
    for (let v = Math.max(0, y - 1); v <= Math.min(h - 1, y + 1); v++) for (let u = Math.max(0, x - 1); u <= Math.min(w - 1, x + 1); u++) { const k = (v * w + u) * 4; avg[0] += d[k]; avg[1] += d[k + 1]; avg[2] += d[k + 2]; n++; }
    return Math.min(own, Math.hypot(avg[0] / n - c[0], avg[1] / n - c[1], avg[2] / n - c[2]));
  };
}

/** Clear the background joined to the starting pixels, in place; or all of it, if everywhere. */
function clearFrom(d, w, h, c, tol, starts, everywhere) {
  const n = w * h, far = distances(d, w, h, backgroundField(d, w, h, c, tol, starts));
  const fade = (i, q) => { d[i * 4 + 3] = Math.round(d[i * 4 + 3] * Math.min(1, Math.max(0, (q - tol) / (tol * 0.4 + 10)))); };
  if (everywhere) { for (let i = 0; i < n; i++) if (d[i * 4 + 3]) fade(i, far(i)); return; }
  const done = new Uint8Array(n), stack = [];
  const visit = (i) => {
    if (done[i]) return;
    done[i] = 1;
    if (d[i * 4 + 3] < 8) { stack.push(i); return; }
    const q = far(i);
    if (q < tol) { stack.push(i); d[i * 4 + 3] = 0; } else fade(i, q);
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
  const starts = [];
  for (let x = 0; x < w; x++) starts.push(x, (h - 1) * w + x);
  for (let y = 0; y < h; y++) starts.push(y * w, y * w + w - 1);
  clearFrom(d, w, h, c, tol, starts, !edgesOnly);
}

/** Clear the area of similar colour around a clicked spot (0–1 across the picture), in place. */
export function clearSpot(d, w, h, tol, [fx, fy]) {
  const x = Math.min(w - 1, Math.max(0, Math.floor(fx * w))), y = Math.min(h - 1, Math.max(0, Math.floor(fy * h))), i = y * w + x;
  if (d[i * 4 + 3] < 8) return; // already clear
  const c = [0, 0, 0]; let n = 0;
  for (let v = Math.max(0, y - 1); v <= Math.min(h - 1, y + 1); v++) for (let u = Math.max(0, x - 1); u <= Math.min(w - 1, x + 1); u++) { const k = (v * w + u) * 4; for (let m = 0; m < 3; m++) c[m] += d[k + m]; n++; }
  clearFrom(d, w, h, c.map((v) => v / n), tol, [i]);
}

/**
 * Fill the masked pixels in from the background around them, in place: smooth colour first, then a
 * patch of nearby grain so the repair does not look like a smudge. mask: 1 where filling is wanted.
 */
export function coverUp(d, w, h, mask) {
  const seen = new Uint8Array(w * h), reach = Math.max(4, Math.round(Math.max(w, h) / 90));
  const around = (i, fn) => { const x = i % w; if (x) fn(i - 1); if (x < w - 1) fn(i + 1); if (i >= w) fn(i - w); if (i < w * (h - 1)) fn(i + w); };
  for (let first = 0; first < mask.length; first++) {
    if (!mask[first] || seen[first]) continue;
    const hole = [first]; seen[first] = 1;
    for (let q = 0; q < hole.length; q++) around(hole[q], (i) => { if (mask[i] && !seen[i]) { seen[i] = 1; hole.push(i); } });
    // The rim: pixels within reach of the hole. Its commonest colour is taken as the background.
    const rim = [], inRim = new Set(); let edge = hole;
    for (let s = 0; s < reach; s++) { const more = []; for (const i of edge) around(i, (k) => { if (!mask[k] && !inRim.has(k) && d[k * 4 + 3] > 128) { inRim.add(k); more.push(k); rim.push(k); } }); edge = more; }
    if (!rim.length) continue;
    const bins = new Map();
    for (const i of rim) { const k = (d[i * 4] >> 5) << 6 | (d[i * 4 + 1] >> 5) << 3 | d[i * 4 + 2] >> 5, b = bins.get(k) || [0, 0, 0, 0]; b[0] += d[i * 4]; b[1] += d[i * 4 + 1]; b[2] += d[i * 4 + 2]; b[3]++; bins.set(k, b); }
    const top = [...bins.values()].sort((a, b) => b[3] - a[3])[0], c = [top[0] / top[3], top[1] / top[3], top[2] / top[3]];
    let good = rim.filter((i) => dist(d, i * 4, c) < 60); if (good.length < rim.length * 0.1) good = rim;

    let x0 = w, y0 = h, x1 = 0, y1 = 0;
    for (const l of [hole, rim]) for (const i of l) { const x = i % w, y = Math.floor(i / w); if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    // Average the rim into ever coarser grids, then fill gaps back down from coarse to fine.
    let lw = x1 - x0 + 1, lh = y1 - y0 + 1, level = { w: lw, h: lh, v: new Float32Array(lw * lh * 4) };
    for (const i of good) { const o = ((Math.floor(i / w) - y0) * lw + (i % w) - x0) * 4; for (let m = 0; m < 3; m++) level.v[o + m] = d[i * 4 + m]; level.v[o + 3] = 1; }
    const levels = [level];
    while (level.w > 1 || level.h > 1) {
      const a = level, b = { w: Math.ceil(a.w / 2), h: Math.ceil(a.h / 2) }; b.v = new Float32Array(b.w * b.h * 4);
      for (let y = 0; y < a.h; y++) for (let x = 0; x < a.w; x++) { const p = (y * a.w + x) * 4, o = ((y >> 1) * b.w + (x >> 1)) * 4, k = a.v[p + 3]; if (k) { for (let m = 0; m < 3; m++) b.v[o + m] += a.v[p + m] * k; b.v[o + 3] += k; } }
      for (let o = 0; o < b.v.length; o += 4) if (b.v[o + 3]) { for (let m = 0; m < 3; m++) b.v[o + m] /= b.v[o + 3]; b.v[o + 3] = Math.min(1, b.v[o + 3]); }
      levels.push(level = b);
    }
    for (let l = levels.length - 2; l >= 0; l--) {
      const a = levels[l], b = levels[l + 1];
      for (let y = 0; y < a.h; y++) for (let x = 0; x < a.w; x++) {
        const o = (y * a.w + x) * 4; if (a.v[o + 3]) continue;
        const fx = Math.min(b.w - 1, Math.max(0, x / 2 - 0.25)), fy = Math.min(b.h - 1, Math.max(0, y / 2 - 0.25)), X = Math.floor(fx), Y = Math.floor(fy), u = fx - X, v = fy - Y;
        const p = (Y * b.w + X) * 4, r = X < b.w - 1 ? 4 : 0, s = Y < b.h - 1 ? b.w * 4 : 0;
        for (let m = 0; m < 3; m++) a.v[o + m] = (b.v[p + m] * (1 - u) + b.v[p + r + m] * u) * (1 - v) + (b.v[p + s + m] * (1 - u) + b.v[p + s + r + m] * u) * v;
        a.v[o + 3] = 1;
      }
    }

    // Grain: the plainest nearby squares that match the background, shuffled so no pattern repeats.
    const T = Math.max(6, Math.round(Math.max(w, h) / 45)), step = Math.max(2, T >> 1); const squares = [];
    for (let y = Math.max(0, y0 - 4 * T); y + T <= Math.min(h, y1 + 4 * T); y += step) for (let x = Math.max(0, x0 - 4 * T); x + T <= Math.min(w, x1 + 4 * T); x += step) {
      const a = [0, 0, 0]; let sq = 0, ok = true;
      for (let v = 0; ok && v < T; v++) for (let u = 0; u < T; u++) { const i = (y + v) * w + x + u; if (mask[i] || d[i * 4 + 3] < 200) { ok = false; break; } for (let m = 0; m < 3; m++) { const q = d[i * 4 + m]; a[m] += q; sq += q * q; } }
      if (!ok) continue;
      const N = T * T, mean = a.map((q) => q / N), spread = sq / N - mean[0] ** 2 - mean[1] ** 2 - mean[2] ** 2, s = spread + 0.3 * ((mean[0] - c[0]) ** 2 + (mean[1] - c[1]) ** 2 + (mean[2] - c[2]) ** 2);
      squares.push({ x, y, mean, s });
    }
    squares.sort((a, b) => a.s - b.s);
    const pick = squares.slice(0, 40).filter((q) => q.s < squares[0].s * 1.6 + 30), base = levels[0], out = new Float32Array(hole.length * 3);
    hole.forEach((i, k) => {
      const x = i % w - x0, y = Math.floor(i / w) - y0, o = (y * lw + x) * 4;
      const r = Math.imul(Math.floor(x / T) * 73856093 ^ Math.floor(y / T) * 19349663, 2654435761) >>> 8, best = pick[(r >> 2) % pick.length];
      const u = r & 1 ? x % T : T - 1 - x % T, v = r & 2 ? y % T : T - 1 - y % T, g = best && ((best.y + v) * w + best.x + u) * 4;
      for (let m = 0; m < 3; m++) out[k * 3 + m] = base.v[o + m] + (best ? d[g + m] - best.mean[m] : 0);
    });
    hole.forEach((i, k) => { for (let m = 0; m < 3; m++) d[i * 4 + m] = out[k * 3 + m]; });
  }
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

// The editor works on pictures up to MAX pixels; printing goes back to the file for up to PRINT_MAX.
const MAX = 2600, PRINT_MAX = 6000, PAD = 0.12, MASK = 1000;

/** A picture's pixels, at most max along its longer side. `full` on the result is the size printing can use. */
export async function loadPicture(blob, max = MAX) {
  const url = URL.createObjectURL(blob);
  try {
    const im = new Image(); im.src = url; await im.decode();
    let w = im.naturalWidth || 1200, h = im.naturalHeight || 1200;
    // SVGs have no pixels of their own, so draw them big.
    const long = Math.max(w, h), svg = blob.type.includes('svg');
    const s = svg ? (max === MAX ? 2000 : max) / long : Math.min(1, max / long), most = svg ? PRINT_MAX / long : Math.min(1, PRINT_MAX / long);
    const c = canvas(Math.max(1, w * s), Math.max(1, h * s));
    const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(im, 0, 0, c.width, c.height);
    c.full = [Math.round(w * most), Math.round(h * most)];
    return c;
  } finally { URL.revokeObjectURL(url); }
}

/** Masks and cut-outs cover the picture plus a margin, so outlines have room. */
export function paddedSize(pic) { const p = Math.max(pic.width, pic.height) * PAD; return [pic.width + 2 * p, pic.height + 2 * p]; }
export function newMask(pic) { const [w, h] = paddedSize(pic), s = MASK / Math.max(w, h); return canvas(w * s, h * s); }

/** A mask's painted area at the picture's own size, as alpha values. */
function maskPixels(mask, pic) {
  const c = canvas(pic.width, pic.height), g = c.getContext('2d', { willReadFrequently: true }), [w, h] = paddedSize(pic);
  g.drawImage(mask, (pic.width - w) / 2, (pic.height - h) / 2, w, h);
  return g.getImageData(0, 0, c.width, c.height).data;
}
/** The picture with the covered-up parts filled in. */
export function covered(src, mask) {
  const c = canvas(src.width, src.height), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(src, 0, 0);
  const im = g.getImageData(0, 0, c.width, c.height), a = maskPixels(mask, src), m = new Uint8Array(c.width * c.height);
  for (let i = 0; i < m.length; i++) m[i] = a[i * 4 + 3] > 90 ? 1 : 0;
  coverUp(im.data, c.width, c.height, m); g.putImageData(im, 0, 0);
  return clone(c);
}
/** Run fn, which clears background, then put back whatever was painted as "not background". */
function protecting(im, pic, keep, fn) {
  const was = keep && im.data.slice(); fn();
  if (!keep) return;
  const a = maskPixels(keep, pic);
  for (let i = 3; i < a.length; i += 4) if (a[i] > 90) im.data[i] = was[i];
}

export function process(src, p, keep) {
  const c = canvas(src.width, src.height), g = c.getContext('2d', { willReadFrequently: true });
  // A touch of blur first stops fine hatching turning into speckle.
  const blur = p.flat ? Math.max(src.width, src.height) / 1100 : 0;
  g.filter = `saturate(${p.sat}%) contrast(${p.contrast}%)${blur ? ` blur(${blur}px)` : ''}`;
  g.drawImage(src, 0, 0); g.filter = 'none';
  if (p.paper || p.flat || p.recolor) {
    const im = g.getImageData(0, 0, c.width, c.height);
    if (p.paper) protecting(im, src, keep, () => { knockOutPaper(im.data, c.width, c.height, p.paper, p.edgesOnly); for (const s of p.spots) clearSpot(im.data, c.width, c.height, p.paper, s); });
    if (p.recolor) recolour(im.data, p.dark, p.mid, p.light);
    if (p.flat) flatten(im.data, p.flat);
    g.putImageData(im, 0, 0);
  }
  return clone(c);
}

/** The picture without its background, for the parts that break out of the frame. */
export function withoutBackground(done, tol, spots, keep) {
  const c = canvas(done.width, done.height), g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(done, 0, 0);
  const im = g.getImageData(0, 0, c.width, c.height);
  protecting(im, done, keep, () => {
    knockOutPaper(im.data, c.width, c.height, tol, true);
    for (const s of spots) clearSpot(im.data, c.width, c.height, tol, s);
  });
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

/** Everything render() needs for a sign that is not open in the editor. Same steps as the editor takes. */
export function composeLayers({ pic: p }, { src, back, erase, out, keep, cover }) {
  if (!src) return { backdrop: back };
  const done = process(cover ? covered(src, cover) : src, p, keep), art = cutOut(done, erase);
  const free = p.skip ? tidyEdge(cutOut(withoutBackground(done, p.skip, p.spots, keep), erase), p.smooth) : art, painted = out && keepMasked(free, out);
  const shape = p.escape === 'all' ? free : p.escape === 'paint' ? painted : null;
  return { backdrop: back, art, free, out: painted, edgeIn: p.cutW && p.cutIn ? outlineOf(art, p) : null, edgeOut: shape && p.cutW ? outlineOf(shape, p) : null, picW: src.width, size: [art.width, art.height] };
}

/**
 * The same layers with full-size detail, for printing. Shapes come from the working-size layers, so what was cut
 * out on screen is cut out the same way on paper; only the colours inside them are drawn again from the files.
 * width: the printed sign's width in pixels, so no more detail is loaded than the paper can show.
 */
export async function sharpen(sign, layers, { src, back, cover, picture, backdrop }, width) {
  const p = sign.pic, bigger = async (small, blob, w) => {
    const want = Math.min(small.full[0], width * w / 1000);
    if (!blob || want < small.width * 1.05) return null;
    return loadPicture(blob, Math.ceil(want * Math.max(...small.full) / small.full[0]));
  };
  const out = { ...layers };
  if (back) out.backdrop = await bigger(back, backdrop, sign.backdrop.w) || back;
  // Flat colours are chosen from the working-size picture, and have no fine detail to gain.
  const big = src && !p.flat ? await bigger(src, picture, p.w) : null;
  if (!big) return out;
  const detail = process(big, { ...p, paper: 0 }, null), size = paddedSize(big).map(Math.round);
  if (cover) {
    // Leave holes where something was covered up, so the repair shows and not what is under it.
    const m = canvas(src.width, src.height), g = m.getContext('2d'), im = g.createImageData(m.width, m.height), a = maskPixels(cover, src);
    for (let i = 3; i < a.length; i += 4) if (a[i] > 40) im.data[i] = 255;
    g.putImageData(im, 0, 0);
    const d = detail.getContext('2d'); d.globalCompositeOperation = 'destination-out'; d.drawImage(m, 0, 0, detail.width, detail.height);
  }
  const fill = (small) => {
    if (!small) return small;
    const c = canvas(...size), g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(small, 0, 0, c.width, c.height);
    g.globalCompositeOperation = 'source-atop'; g.drawImage(detail, (c.width - detail.width) / 2, (c.height - detail.height) / 2);
    return c;
  };
  const art = fill(layers.art), free = p.escape !== 'all' ? null : layers.free === layers.art ? art : fill(layers.free);
  return { ...out, art, free, out: p.escape === 'paint' ? fill(layers.out) : null, picW: big.width, size };
}

/** Whether two pictures are copies of one another at different sizes: same shape, and alike all over. */
export function samePicture(a, b) {
  if (Math.abs(a.width / a.height / (b.width / b.height) - 1) > 0.01) return false;
  const N = 32, small = (src) => { const c = canvas(N, N), g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.fillStyle = '#fff'; g.fillRect(0, 0, N, N); g.drawImage(src, 0, 0, N, N); return g.getImageData(0, 0, N, N).data; };
  return alike(small(a), small(b));
}
/** Whether two small pictures' pixels differ by only a little on average. */
export function alike(a, b) { let t = 0; for (let i = 0; i < a.length; i++) t += Math.abs(a[i] - b[i]); return t / a.length < 5; }

/** A tint over everything in the picture that counts as background. */
export function backgroundMarks(src, kept) {
  const c = cutOut(src, null), g = c.getContext('2d');
  g.globalCompositeOperation = 'source-in'; g.fillStyle = '#ff2fa0'; g.fillRect(0, 0, c.width, c.height);
  g.globalCompositeOperation = 'destination-out'; g.drawImage(kept, (c.width - kept.width) / 2, (c.height - kept.height) / 2);
  return c;
}
