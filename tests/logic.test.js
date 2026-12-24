import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { alike, coverUp, harden, knockOutPaper, clearSpot, flatten, recolour } from '../static/js/image.js';
import { tile, pdf, SIZES, bordered } from '../static/js/print.js';
import { newSign, applyStyle, STYLES, FONTS } from '../static/js/sign.js';

import { packSign, unpackSign } from '../static/js/signfile.js';

test('a sign file round-trips its settings, picture and brushwork', async () => {
  const sign = newSign(); sign.words.name.text = 'The Goose\n& Crème'; sign.pic.spots = [[0.1, 0.2]];
  const d = await unpackSign(packSign({ sign, picture: new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' }), erase: null, out: new Blob(['mask'], { type: 'image/png' }) }));
  assert.deepEqual(d.sign, sign); assert.equal(d.erase, null); assert.equal(await d.out.text(), 'mask');
  assert.equal(d.picture.type, 'image/png'); assert.deepEqual([...new Uint8Array(await d.picture.arrayBuffer())], [1, 2, 3]);
});
test('a sign file with odd settings falls back to defaults', async () => {
  const d = await unpackSign(packSign({ sign: { words: { name: { text: 5 }, top: null }, pic: { flat: 1e9, spots: ['x', [1, 2]] }, extra: 1 } }));
  assert.equal(d.sign.words.name.text, newSign().words.name.text); assert.equal(d.sign.pic.flat, 20);
  assert.deepEqual(d.sign.pic.spots, [[1, 2]]); assert.equal(d.sign.extra, undefined);
});
test('other files and cut-off sign files are refused', async () => {
  await assert.rejects(unpackSign(new Blob(['hello there'])), /isn’t a pub sign/);
  const whole = packSign({ sign: newSign(), picture: new Blob(['12345']) });
  await assert.rejects(unpackSign(whole.slice(0, whole.size - 2)), /damaged/);
});

import { shuffle, contrast } from '../static/js/shuffle.js';

test('randomising keeps the words, picture and frame position, and stays readable', () => {
  let seed = 7; const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const start = newSign(); start.words.extra.text = 'The'; start.words.extra.back = 'panel'; start.pic.x = 123; start.pic.spots = [[0.1, 0.2]]; start.backdrop.x = 77;
  const original = JSON.stringify(start), files = FONTS.map(([id]) => id), looks = new Set(); let s = start;
  for (let i = 0; i < 500; i++) {
    s = shuffle(s, [['colours', 'shapes', 'lettering'], ['colours'], ['shapes'], ['lettering']][i % 4], random);
    assert.deepEqual(s.pic, start.pic); assert.deepEqual(s.backdrop, start.backdrop);
    for (const k of ['top', 'bottom', 'side']) assert.equal(s.frame[k], start.frame[k]);
    for (const k of ['top', 'name', 'extra']) { assert.equal(s.words[k].text, start.words[k].text); assert.equal(s.words[k].x, start.words[k].x); assert.ok(files.includes(s.words[k].font)); }
    assert.equal(s.words.extra.back, 'panel');
    assert.ok(contrast(s.words.name.color, s.board.color) >= 3.5); assert.ok(contrast(s.words.top.color, s.band.on ? s.band.color : s.board.color) >= 3.5);
    assert.ok(s.words.top.y < s.frame.top && s.words.name.y > s.frame.bottom);
    looks.add(JSON.stringify(s));
  }
  assert.equal(looks.size, 500); assert.equal(JSON.stringify(start), original);
});
test('randomising one thing leaves the others alone', () => {
  const s = newSign(), l = shuffle(s, ['lettering']), c = shuffle(s, ['colours']);
  assert.deepEqual(l.board, s.board); assert.deepEqual(l.frame, s.frame); assert.notEqual(l.words.name.font, s.words.name.font);
  assert.equal(c.frame.shape, s.frame.shape); assert.equal(c.words.name.font, s.words.name.font); assert.notEqual(c.board.color, s.board.color);
});

import { packBackup, unpackBackup, planRestore, zip } from '../static/js/backup.js';

test('a backup holds everything, stores shared pictures once, and restores without replacing', async () => {
  const pic = () => new Blob([new Uint8Array(50000).fill(7)], { type: 'image/png' }), t = new Blob(['t'], { type: 'image/jpeg' });
  const data = () => ({ sign: newSign(), picture: pic(), erase: null, out: null, keep: null, cover: null, backdrop: null });
  const all = { signs: [{ id: 'a', updated: 5, thumb: t, data: data() }, { id: 'b', updated: 6, thumb: t, data: data() }], versions: [{ id: 'v', signId: 'a', at: 4, label: 'One', thumb: t, data: data() }], pictures: [{ id: 'p', name: 'Pig', added: 1, blob: pic(), thumb: t }] };
  const file = await packBackup(all); assert.ok(file.size < 80000);
  const got = await unpackBackup(file); assert.equal(got.signs.length, 2); assert.deepEqual(got.signs[0].data.sign, all.signs[0].data.sign); assert.equal(got.versions[0].data.picture.size, 50000); assert.equal(got.pictures[0].blob.type, 'image/png');
  const count = (p) => [p.signs.length, p.versions.length, p.pictures.length], none = { signs: [], versions: [], pictures: [] };
  assert.deepEqual(count(planRestore(got, none)), [2, 1, 1]); assert.deepEqual(count(planRestore(got, all)), [0, 0, 0]);
  const edited = { ...all, signs: [{ ...all.signs[0], updated: 9 }, all.signs[1]] }, p = planRestore(got, edited);
  assert.deepEqual(count(p), [1, 1, 0]); assert.notEqual(p.signs[0].id, 'a'); assert.equal(p.versions[0].signId, p.signs[0].id);
  const twice = { signs: [...edited.signs, ...p.signs], versions: [...all.versions, ...p.versions], pictures: all.pictures };
  assert.deepEqual(count(planRestore(got, twice)), [0, 0, 0]);
  await assert.rejects(unpackBackup(file.slice(0, file.size - 9)), /damaged/);
});

import { gridFor, arrange } from '../static/js/gallery.js';

test('galleries are tidy grids, with signs that never overlap or spill out', () => {
  const grids = { 1: '1x1', 2: '2x1', 3: '3x1', 4: '2x2', 5: '3x2', 6: '3x2', 8: '4x2', 9: '3x3', 12: '4x3' };
  for (const n in grids) { const g = gridFor(Number(n)); assert.equal(`${g.cols}x${g.rows}`, grids[n]); }
  for (let n = 1; n <= 20; n++) {
    const { width, height, places } = arrange(n, 100, 10); assert.equal(places.length, n);
    for (const [i, p] of places.entries()) { assert.ok(p.x >= 10 && p.y >= 10 && p.x + 110 <= width && p.y + 151 <= height); for (const q of places.slice(0, i)) assert.ok(Math.abs(p.x - q.x) >= 110 || Math.abs(p.y - q.y) >= 151); }
  }
});

test('copies of a picture count as alike, different pictures do not', () => {
  const a = Uint8ClampedArray.from({ length: 4096 }, (_, i) => (i * 37) % 251), near = a.map((v, i) => v + (i % 3) - 1), other = a.map((v) => 255 - v);
  assert.ok(alike(a, a)); assert.ok(alike(a, near)); assert.ok(!alike(a, other));
});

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
test('background that fades from one colour to another is all cleared, but not the subject', () => {
  const w = 120, h = 60, d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const t = x / w, grain = ((x * 7 + y * 13) % 5 - 2) * 6, on = Math.hypot(x - 60, y - 30) < 12;
    d.set(on ? [90, 130, 50, 255] : [210 - 45 * t + grain, 175 + 20 * t + grain, 145 + 50 * t + grain, 255], (y * w + x) * 4);
  }
  knockOutPaper(d, w, h, 45, true);
  const a = (x, y) => d[(y * w + x) * 4 + 3];
  for (const [x, y] of [[2, 2], [117, 3], [30, 30], [90, 50], [118, 57]]) assert.equal(a(x, y), 0, `${x},${y}`);
  assert.equal(a(60, 30), 255); assert.equal(a(53, 30), 255);
});
test('covering up replaces ink with the paper around it and touches nothing else', () => {
  const w = 60, h = 40, d = new Uint8ClampedArray(w * h * 4), mask = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) d.set([180, 182, 185, 255], i * 4);
  for (let x = 20; x < 40; x++) { d.set([10, 10, 10, 255], (20 * w + x) * 4); for (let y = 17; y < 24; y++) mask[y * w + x] = 1; }
  d.set([10, 10, 10, 255], (5 * w + 5) * 4);
  coverUp(d, w, h, mask);
  for (let x = 20; x < 40; x++) assert.ok(Math.abs(d[(20 * w + x) * 4] - 180) < 4);
  assert.equal(d[(5 * w + 5) * 4], 10);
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
test('bordered signs keep their shape and clear a 0.24 inch border on every paper', () => {
  for (const size in SIZES) {
    const b = bordered(size);
    assert.ok(b.x > 6.2 && b.y > 6.2, size); assert.ok(Math.abs(b.h / b.w - 1.414) < 1e-9);
    assert.ok(Math.abs(2 * b.x + b.w - b.pw) < 1e-9 && Math.abs(2 * b.y + b.h - b.ph) < 1e-9);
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
  const s = newSign(); s.words.name.text = 'The Goose'; s.pic.x = 12; s.backdrop.x = 34;
  const files = readdirSync(new URL('../static/fonts', import.meta.url));
  for (const [id, , w] of FONTS) assert.ok(files.includes(`${id}-${w}.woff2`));
  for (const k in STYLES) {
    const r = applyStyle(s, k);
    assert.equal(r.words.name.text, 'The Goose'); assert.equal(r.pic.x, 12); assert.equal(r.backdrop.x, 34);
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
