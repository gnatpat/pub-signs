import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { harden, knockOutPaper, clearSpot, flatten, recolour } from '../static/js/image.js';
import { tile, pdf, SIZES } from '../static/js/print.js';
import { newSign, applyStyle, STYLES, FONTS } from '../static/js/sign.js';

// 7x7 cream paper with a black ring, cream inside.
function ring() {
  const d = new Uint8ClampedArray(7 * 7 * 4);
  for (let y = 0; y < 7; y++) for (let x = 0; x < 7; x++) {
    const on = Math.max(Math.abs(x - 3), Math.abs(y - 3)) === 2;
    d.set(on ? [0, 0, 0, 255] : [240, 225, 190, 255], (y * 7 + x) * 4);
  }
  return d;
}
const alpha = (d, x, y) => d[(y * 7 + x) * 4 + 3];

test('knocking out paper from the edges keeps enclosed areas', () => {
  const d = ring(); knockOutPaper(d, 7, 7, 40, true);
  assert.equal(alpha(d, 0, 0), 0); assert.equal(alpha(d, 1, 1), 255); assert.equal(alpha(d, 3, 3), 255);
});
test('knocking out paper everywhere clears enclosed areas too', () => {
  const d = ring(); knockOutPaper(d, 7, 7, 40, false);
  assert.equal(alpha(d, 3, 3), 0); assert.equal(alpha(d, 1, 1), 255);
});
test('clicking a spot clears only the area it is joined to', () => {
  const d = ring(); clearSpot(d, 7, 7, 40, [0.5, 0.5]);
  assert.equal(alpha(d, 3, 3), 0); assert.equal(alpha(d, 1, 1), 255); assert.equal(alpha(d, 0, 0), 255);
});
test('harden drops faint edges and fills strong ones', () => {
  const d = new Uint8ClampedArray([9, 9, 9, 40, 9, 9, 9, 128, 9, 9, 9, 220]); harden(d, 4);
  assert.deepEqual([d[3], d[7], d[11]], [0, 128, 255]);
});
test('flatten leaves at most k colours', () => {
  const d = new Uint8ClampedArray(400 * 4).map((_, i) => (i % 4 === 3 ? 255 : (i * 37) % 256));
  flatten(d, 4);
  const seen = new Set(); for (let i = 0; i < d.length; i += 4) seen.add(d.slice(i, i + 3).join());
  assert.ok(seen.size <= 4 && seen.size > 1);
});
test('recolour maps black and white to the end colours', () => {
  const d = new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 255]);
  recolour(d, '#102030', '#808080', '#f0e0d0');
  assert.deepEqual([...d], [16, 32, 48, 255, 240, 224, 208, 255]);
});
test('sheets cover the whole sign, overlap, and stay inside the printable area', () => {
  for (const [w, h] of Object.values(SIZES)) {
    const t = tile(w, h);
    assert.equal(t.sheets.length, t.cols * t.rows);
    const last = t.sheets.at(-1);
    assert.ok(Math.abs(last.x + last.w - w) < 1e-6 && Math.abs(last.y + last.h - h) < 1e-6);
    for (const s of t.sheets) assert.ok(s.w > 0 && s.h > 0 && s.w <= t.pageW - 20 && s.h <= t.pageH - 20);
    if (t.cols > 1) assert.equal(t.sheets[0].x + t.sheets[0].w - t.sheets[1].x, t.overlap);
  }
});
test('pdf offsets point at their objects', async () => {
  const jpeg = new Uint8Array([255, 216, 200, 255, 217]);
  const im = { jpeg, px: 1, py: 1, x: 0, y: 0, w: 210, h: 297 };
  const raw = Buffer.from(await pdf([{ w: 210, h: 297, images: [im], labels: [{ text: 'a (b)', x: 5, y: 5 }] }, { w: 210, h: 297, images: [im] }]).arrayBuffer()).toString('latin1');
  const at = Number(raw.match(/startxref\n(\d+)/)[1]);
  assert.ok(raw.slice(at).startsWith('xref'));
  [...raw.slice(at).matchAll(/(\d{10}) 00000 n/g)].forEach((m, i) => assert.ok(raw.slice(Number(m[1])).startsWith(`${i + 1} 0 obj`)));
  assert.match(raw, /\/Count 2/);
});
test('styles keep the words and picture, and use bundled fonts', () => {
  const s = newSign(); s.words.name.text = 'The Goose'; s.pic.x = 12;
  const files = readdirSync(new URL('../static/fonts', import.meta.url));
  for (const [id, , w] of FONTS) assert.ok(files.includes(`${id}-${w}.woff2`));
  for (const k in STYLES) {
    const r = applyStyle(s, k);
    assert.equal(r.words.name.text, 'The Goose'); assert.equal(r.pic.x, 12);
    for (const t of Object.values(r.words)) assert.ok(FONTS.some(([id]) => id === t.font));
  }
});
test('no root-absolute paths, so it works under /pub-signs/', () => {
  for (const f of ['index.html', 'style.css', ...readdirSync(new URL('../static/js', import.meta.url)).map((n) => `js/${n}`)])
    assert.doesNotMatch(readFileSync(new URL(`../static/${f}`, import.meta.url), 'utf8'), /(src|href)="\/|url\(["']?\/|(fetch|from|import)\s*\(?["'`]\//, f);
});
test('every example picture is bundled with its thumbnail', async () => {
  const { EXAMPLES } = await import('../static/js/examples.js');
  const files = readdirSync(new URL('../static/examples', import.meta.url));
  for (const [f] of EXAMPLES) assert.ok(files.includes(`${f}.jpg`) && files.includes(`${f}-small.jpg`), f);
});
