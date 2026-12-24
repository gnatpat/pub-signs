// Several signs in one picture.
import { W, H } from './sign.js';

/** Columns and rows for n signs: a wide-ish block with few gaps. 6 → 3×2, 8 → 4×2. */
export function gridFor(n) {
  let best = null;
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols), score = Math.abs(Math.log(cols * W / (rows * H) / 1.1)) + 0.25 * (cols * rows - n);
    if (!best || score < best.score - 1e-9) best = { cols, rows, score };
  }
  return best ? { cols: best.cols, rows: best.rows } : { cols: 0, rows: 0 };
}

/** Where each of n signs goes, w wide with a gap between and around. A short last row is centred. */
export function arrange(n, w, gap) {
  const { cols, rows } = gridFor(n), h = Math.round(w * H / W), places = [];
  for (let i = 0; i < n; i++) {
    const r = Math.floor(i / cols), inRow = Math.min(cols, n - r * cols), left = (cols - inRow) * (w + gap) / 2;
    places.push({ x: Math.round(gap + left + (i % cols) * (w + gap)), y: gap + r * (h + gap) });
  }
  return { width: gap + cols * (w + gap), height: gap + rows * (h + gap), places };
}

export function drawGallery(signs, background) {
  const w = signs[0].width, a = arrange(signs.length, w, Math.round(w * 0.09)), c = document.createElement('canvas');
  c.width = a.width; c.height = a.height; const g = c.getContext('2d');
  if (background) { g.fillStyle = background; g.fillRect(0, 0, c.width, c.height); }
  signs.forEach((s, i) => g.drawImage(s, a.places[i].x, a.places[i].y));
  return c;
}
