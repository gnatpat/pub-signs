import { W, H, FONTS, STYLES, newSign, merge, applyStyle } from './sign.js';
import * as pics from './image.js';
import { render, renderToCanvas, drawBleed, frameBox, settle } from './render.js';
import { DPI, signSize, bordered, tile, pdf } from './print.js';
import * as store from './store.js';
import { shuffle } from './shuffle.js';
import { drawGallery, gridFor } from './gallery.js';
import { packSign, unpackSign } from './signfile.js';
import { packBackup, unpackBackup, isBackup, planRestore, zip } from './backup.js';
import { EXAMPLES } from './examples.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const view = $('sign'), stage = $('stage');

// ---- State. Mask canvases are never changed after a stroke ends, so undo can hold references to them.
let id = null, sign = newSign();
let src = null, srcBlob = null, back = null, backBlob = null; // the picture, and the backdrop behind it
let erase = null, out = null, keep = null, cover = null; // painted masks: rubbed out, breaking out, not background, covered up
let done = null, art = null, keyed = null, free = null, outArt = null, edgeIn = null, edgeOut = null, full = null, marks = null; // built from the above
let zoomBy = 1, pan = { x: 0, y: 0 }, fitW = 1; // the view: magnification, canvas offset in CSS px, sign width at 1×
let tool = 'move', boxes = {}, undo = [], redo = [], last;

const ruler = pics.canvas(1, 1).getContext('2d'); // for measuring words
const snap = () => (settle(ruler, sign), { json: JSON.stringify(sign), src, srcBlob, back, backBlob, erase, out, keep, cover });
function restore(s) { sign = merge(newSign(), JSON.parse(s.json)); ({ src, srcBlob, back, backBlob, erase, out, keep, cover } = s); rebuild(); sync(); }
function commit() {
  const now = snap();
  if (last && now.json === last.json && now.src === last.src && ['back', 'erase', 'out', 'keep', 'cover'].every((k) => now[k] === last[k])) return;
  if (last) undo.push(last);
  if (undo.length > 40) undo.shift();
  redo = []; last = now; historyButtons(); saveSoon();
}
function step(from, to) { if (!from.length) return; to.push(last); last = from.pop(); restore(last); historyButtons(); saveSoon(); }
function historyButtons() { $('undo').disabled = !undo.length; $('redo').disabled = !redo.length; }

// ---- Building the picture's layers
const QUICK = 700; // outline resolution while a brush is moving
function buildOut(quick) {
  outArt = free && out ? pics.keepMasked(free, out) : null;
  const shape = sign.pic.escape === 'all' ? free : sign.pic.escape === 'paint' ? outArt : null;
  edgeOut = shape && sign.pic.cutW ? pics.outlineOf(shape, sign.pic, quick) : null;
}
function buildFree(quick) { free = keyed && keyed !== done ? pics.tidyEdge(pics.cutOut(keyed, erase), sign.pic.smooth) : art; buildOut(quick); }
function buildKeyed() { keyed = done && sign.pic.skip ? pics.withoutBackground(done, sign.pic.skip, sign.pic.spots, keep) : done; marks = null; }
function buildArt(quick) {
  art = done && pics.cutOut(done, erase);
  edgeIn = art && sign.pic.cutW && sign.pic.cutIn ? pics.outlineOf(art, sign.pic, quick) : null;
  buildFree(quick);
}
function rebuild() {
  // Filling in is slow on big pictures, so only redo it when the painting changes.
  if (!cover || !src) filled = null; else if (!filled || filled.src !== src || filled.cover !== cover) filled = { src, cover, pic: pics.covered(src, cover) };
  done = src && pics.process(filled ? filled.pic : src, sign.pic, keep); full = null;
  buildKeyed(); buildArt(); draw();
}
let rebuildTimer, filled = null;
const rebuildSoon = () => { clearTimeout(rebuildTimer); rebuildTimer = setTimeout(rebuild, 90); };
const layers = () => (art ? { backdrop: back, art, free, out: outArt, edgeIn, edgeOut, picW: src.width, size: [art.width, art.height] } : { backdrop: back });

let queued = false;
function draw() { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; paint(); }); } }
function paint() {
  settle(ruler, sign);
  const cw = Math.max(40, Math.min(stage.clientWidth, stage.clientHeight * W / H)), dpr = Math.min(2, devicePixelRatio || 1);
  // Zoomed in, the canvas grows to fill the stage and then shows part of the sign.
  const signW = cw * zoomBy, signH = signW * H / W, vw = Math.min(stage.clientWidth, signW), vh = Math.min(stage.clientHeight, signH);
  fitW = cw; pan.x = Math.min(0, Math.max(vw - signW, pan.x)); pan.y = Math.min(0, Math.max(vh - signH, pan.y));
  const pw = Math.round(vw * dpr), ph = Math.round(vh * dpr);
  if (view.width !== pw || view.height !== ph) { view.width = pw; view.height = ph; view.style.width = `${vw}px`; view.style.height = `${vh}px`; }
  const g = view.getContext('2d');
  g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, pw, ph); g.translate(pan.x * dpr, pan.y * dpr); g.scale(signW * dpr / W, signW * dpr / W);
  let ghost = null;
  if (['out', 'in', 'spot', 'keep', 'cover'].includes(tool)) ghost = art;
  let shown = null;
  if (src && (tool === 'spot' || tool === 'keep')) shown = marks ||= pics.backgroundMarks(src, keyed);
  if (tool === 'cover' && drag && drag.mask) shown = drag.mask;
  if (tool === 'fix' && done) ghost = full ||= pics.cutOut(done, null);
  boxes = render(g, sign, layers(), { ghost, marks: shown });
  $('empty').hidden = !!src;
}

// ---- Saving
let saveTimer, saving = Promise.resolve();
const maskBlobs = new WeakMap();
const toBlob = (c, type, q) => new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('The browser could not make that image'))), type, q));
async function maskBlob(c) { if (!c) return null; if (!maskBlobs.has(c)) maskBlobs.set(c, await toBlob(c, 'image/png')); return maskBlobs.get(c); }
const title = (s = sign) => s.words.name.text.replace(/\s+/g, ' ').trim() || 'Unnamed sign';
async function pack() {
  const s = JSON.parse(JSON.stringify(sign)), masks = { erase, out, keep, cover }, picture = srcBlob, backdrop = backBlob;
  const thumb = await toBlob(renderToCanvas(s, layers(), 300, '#fff'), 'image/jpeg', 0.85);
  return { thumb, data: { sign: s, picture, backdrop, erase: await maskBlob(masks.erase), out: await maskBlob(masks.out), keep: await maskBlob(masks.keep), cover: await maskBlob(masks.cover) } };
}
function saveSoon() { $('status').textContent = 'Saving…'; clearTimeout(saveTimer); saveTimer = setTimeout(save, 500); }
function save() {
  clearTimeout(saveTimer); saveTimer = null;
  const target = id, packed = pack();
  packed.catch(() => {});
  saving = saving.then(async () => {
    await store.putSign({ id: target, updated: Date.now(), ...await packed });
    localStorage.setItem('pub-sign:last', target);
    if (!saveTimer) $('status').textContent = 'Saved in this browser';
  }).catch((e) => { console.error(e); $('status').textContent = `Not saved: ${e.message}`; });
  return saving;
}
async function flush() { if (saveTimer) await save(); else await saving; }

async function maskCanvas(blob) { if (!blob) return null; const c = await pics.loadPicture(blob); maskBlobs.set(c, blob); return c; }
/** A saved sign's settings and its pictures and masks, opened up. */
async function unpacked(data) {
  const [picture, e, o, k, c, b] = await Promise.all([data.picture ? pics.loadPicture(data.picture) : null, maskCanvas(data.erase), maskCanvas(data.out), maskCanvas(data.keep), maskCanvas(data.cover), data.backdrop ? pics.loadPicture(data.backdrop) : null]);
  const s = merge(newSign(), data.sign);
  if (o && data.sign.pic.skip === undefined) s.pic.skip = 0; // painted before backgrounds could be skipped
  return { sign: s, src: picture, back: b, erase: e, out: o, keep: k, cover: c };
}
async function load(data) { ({ sign, src, back, erase, out, keep, cover } = await unpacked(data)); srcBlob = data.picture; backBlob = data.backdrop || null; }
function begin() { undo = []; redo = []; last = snap(); historyButtons(); setZoom(1); setTool(resting()); rebuild(); sync(); }
async function openSign(rec) { await flush(); await load(rec.data); id = rec.id; localStorage.setItem('pub-sign:last', id); begin(); $('status').textContent = 'Saved in this browser'; }
async function startNew() { await flush(); id = store.uid(); sign = newSign(); src = srcBlob = back = backBlob = erase = out = keep = cover = null; begin(); await save(); }

// ---- Pictures
/** Put a file in the library (once, however often it is added). Returns its record and pixels. */
async function addPicture(file, name = file.name) {
  const c = await pics.loadPicture(file);
  const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer()))].map((b) => b.toString(16).padStart(2, '0')).join('');
  let rec = await store.getPicture(hash);
  const whole = file.size <= 40e6; // anything bigger is kept at working size
  if (rec && whole && rec.blob.size !== file.size) { rec.blob = new Blob([file], { type: file.type }); await store.putPicture(rec); } // was once kept shrunk
  if (!rec) {
    const s = Math.min(1, 300 / Math.max(c.width, c.height)), t = pics.canvas(Math.max(1, c.width * s), Math.max(1, c.height * s));
    const g = t.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, t.width, t.height); g.drawImage(c, 0, 0, t.width, t.height);
    rec = { id: hash, name: (name || 'Pasted picture').replace(/\.\w+$/, ''), added: Date.now(), blob: whole ? new Blob([file], { type: file.type }) : await toBlob(c, 'image/png'), thumb: await toBlob(t, 'image/jpeg', 0.85) };
    await store.putPicture(rec);
  }
  return { rec, c };
}
/** Add files to the library. A single one goes straight onto the sign. */
async function takeFiles(files) {
  const shared = files.find((f) => /\.pubsigns?$/.test(f.name));
  if (shared) return openFile(shared);
  if (!files.length) return;
  const use = choosing === 'backdrop' ? useBackdrop : usePicture;
  const failed = []; let one;
  for (const f of files) { try { one = await addPicture(f); } catch (e) { console.error(e); failed.push(f.name); } }
  if (files.length === 1 && one) { use(one.c, one.rec.blob); $('library').close(); } else await showLibrary(choosing);
  if (failed.length) { const m = `Could not add ${failed.join(', ')}. Try a JPG or PNG.`; hint(m); $('libraryNote').textContent = m; }
}
function usePicture(c, blob) {
  if (src && c.full[0] > src.full[0] * 1.1 && pics.samePicture(src, c)) {
    src = c; srcBlob = blob; rebuild(); commit(); sync();
    hint('That’s a sharper copy of the same picture, so I’ve swapped it in and kept everything you’d done.'); return;
  }
  src = c; srcBlob = blob; erase = out = keep = cover = null; Object.assign(sign.pic, { rot: 0, flip: false, spots: [] });
  fit('fill'); rebuild(); commit(); sync(); setTool('move');
}
function useBackdrop(c, blob) {
  const b = frameBox(sign), first = !back; back = c; backBlob = blob;
  Object.assign(sign.backdrop, { x: b.x + b.w / 2, y: b.y + b.h / 2, w: c.width * Math.max(b.w / c.width, b.h / c.height), rot: 0, flip: false });
  // Behind a picture that still has its own background, a backdrop would be hidden.
  const clear = first && src && !sign.pic.paper;
  if (clear) { sign.pic.paper = sign.pic.skip || 45; rebuild(); }
  draw(); commit(); sync(); setTool('back');
  if (clear) hint('I’ve cleared your picture’s background so the backdrop shows. Adjust that with Remove paper. Drag to move the backdrop.');
}
async function pick(load) {
  const use = choosing === 'backdrop' ? useBackdrop : usePicture;
  try { const blob = await load(); use(await pics.loadPicture(blob), blob); $('library').close(); } catch (e) { console.error(e); $('libraryNote').textContent = 'That picture could not be opened.'; }
}
let choosing = 'picture'; // what the library is open for: picture or backdrop
$('library').addEventListener('close', () => { choosing = 'picture'; });
async function showLibrary(what = 'picture') {
  choosing = what; $('libraryT').textContent = what === 'backdrop' ? 'Choose a backdrop' : 'Pictures';
  $('libraryNote').textContent = '';
  const card = (img, name, small, load, ...more) => {
    const b = el('button', { type: 'button', className: 'pic', onclick: () => pick(load) }, img, el('strong', { textContent: name }));
    return el('div', { className: 'card' }, b, ...(small ? [el('small', { textContent: small })] : []), ...more);
  };
  const mine = (await store.listPictures()).map((r) => card(thumb(r.thumb), r.name, '', async () => r.blob, deleter(async () => { await store.deletePicture(r.id); showLibrary(choosing); })));
  const examples = EXAMPLES.map(([f, name, by]) => card(el('img', { src: `examples/${f}-small.jpg`, alt: '' }), name, by, async () => { const r = await fetch(`examples/${f}.jpg`); if (!r.ok) throw new Error(r.status); return r.blob(); }));
  $('myPictures').hidden = !mine.length;
  $('myCards').replaceChildren(...mine); $('exampleCards').replaceChildren(...examples);
  if (!$('library').open) $('library').showModal();
}
/** The library arrived after the first signs did, so bring their pictures in once. */
async function adoptOldPictures() {
  if (localStorage.getItem('pub-sign:library')) return;
  for (const r of await store.listSigns()) if (r.data.picture) await addPicture(r.data.picture, title(r.data.sign));
  localStorage.setItem('pub-sign:library', '1');
}
function fit(how) {
  if (!src) return;
  const b = frameBox(sign), f = how === 'fill' ? Math.max : Math.min;
  Object.assign(sign.pic, { x: b.x + b.w / 2, y: b.y + b.h / 2, w: src.width * f(b.w / src.width, b.h / src.height) });
}
$('choose').onclick = () => showLibrary(); $('addPicture').onclick = () => $('file').click();
$('file').onchange = (e) => { const f = [...e.target.files]; e.target.value = ''; takeFiles(f); };
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => { e.preventDefault(); takeFiles([...e.dataTransfer.files].filter((f) => f.type.startsWith('image/') || /\.pubsigns?$/.test(f.name))); });
addEventListener('paste', (e) => { const f = [...e.clipboardData.files].filter((x) => x.type.startsWith('image/')); if (f.length) { e.preventDefault(); takeFiles(f); } });

// ---- Tools
const HINTS = {
  back: 'Drag to move the backdrop. Scroll or pinch to resize it.',
  lock: 'Locked: nothing on the sign will move. Scroll to zoom in, then drag to look around.',
  move: 'Drag the picture or the words. Scroll or pinch to resize the picture.',
  out: 'Paint over the parts that should burst out of the frame. Scroll to zoom, hold space and drag to look around.',
  spot: 'Pink is what counts as background. Click an area to add it, or adjust the slider.',
  keep: 'Pink is what counts as background. Paint over any part that shouldn’t be.',
  cover: 'Paint over lettering or marks to fill them in with the background around them.',
  in: 'Paint over anything that should go back behind the frame.',
  rub: 'Paint away parts of the picture you don’t want.',
  fix: 'Paint back parts of the picture you removed by hand.',
};
function hint(t) { $('hint').textContent = t; }
/** The tool to come back to: Lock stays on until Move is chosen. */
const resting = () => (localStorage.getItem('pub-sign:locked') ? 'lock' : 'move');
/** Tools that drag things about, and the picture they act on. */
const moving = () => tool === 'move' || tool === 'back';
const movable = () => (tool === 'back' ? back && sign.backdrop : src && sign.pic);
function setTool(t) {
  tool = t; document.querySelectorAll('[data-tool]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.tool === t));
  $('brushRow').hidden = ['lock', 'move', 'back', 'spot'].includes(t); $('skipRow').hidden = !['out', 'in', 'spot', 'keep'].includes(t); $('cursor').hidden = true; view.classList.toggle('brush', !['lock', 'move', 'back', 'spot'].includes(t)); view.style.cursor = { spot: 'crosshair', lock: 'grab' }[t] || ''; hint(HINTS[t]); draw();
}
document.querySelectorAll('[data-tool]').forEach((b) => { b.onclick = () => {
    const t = b.dataset.tool;
    if (t === 'lock') localStorage.setItem('pub-sign:locked', '1'); else if (t === 'move') localStorage.removeItem('pub-sign:locked');
    if (src || ['move', 'lock', 'back'].includes(t)) setTool(t); else hint('Choose a picture first.');
  }; });

const at = (e) => { const r = view.getBoundingClientRect(); const k = W / (fitW * zoomBy); return { x: (e.clientX - r.left - pan.x) * k, y: (e.clientY - r.top - pan.y) * k }; };
/** Magnify the view, keeping the sign still under a screen point (the middle, if none is given). */
function setZoom(z, at) {
  z = Math.min(12, Math.max(1, z));
  const s = stage.getBoundingClientRect(), p = at || { x: s.left + s.width / 2, y: s.top + s.height / 2 };
  // The canvas is centred on the stage and grows with the zoom, up to the stage's size.
  const corner = (w) => [s.left + (s.width - Math.min(s.width, w)) / 2, s.top + (s.height - Math.min(s.height, w * H / W)) / 2];
  const w0 = fitW * zoomBy, w1 = fitW * z, [l0, t0] = corner(w0), [l1, t1] = corner(w1);
  pan = { x: p.x - l1 - (p.x - l0 - pan.x) / w0 * w1, y: p.y - t1 - (p.y - t0 - pan.y) / w0 * w1 }; zoomBy = z;
  $('zoomFit').textContent = `${Math.round(z * 100)}%`; $('zoomOut').disabled = z === 1; draw();
}
$('zoomIn').onclick = () => setZoom(zoomBy * 1.5); $('zoomOut').onclick = () => setZoom(zoomBy / 1.5); $('zoomFit').onclick = () => setZoom(1);
/** Sign position → mask pixel. */
function toMask(p, mask) {
  const c = sign.pic, k = src.width / c.w, a = -c.rot * Math.PI / 180, dx = p.x - c.x, dy = p.y - c.y;
  let x = (dx * Math.cos(a) - dy * Math.sin(a)) * k; const y = (dx * Math.sin(a) + dy * Math.cos(a)) * k;
  if (c.flip) x = -x;
  const m = mask.width / pics.paddedSize(src)[0];
  return { x: x * m + mask.width / 2, y: y * m + mask.height / 2, scale: k * m };
}
function dab(mask, a, b, add) {
  const p = toMask(a, mask), q = toMask(b, mask), g = mask.getContext('2d');
  g.globalCompositeOperation = add ? 'source-over' : 'destination-out';
  g.strokeStyle = '#ff2fa0'; g.lineCap = 'round'; g.lineWidth = $('brush').value / zoomBy * p.scale; // same size on screen, finer when zoomed in
  g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(q.x + 0.01, q.y); g.stroke();
}
const adds = () => ['out', 'rub', 'keep', 'cover'].includes(tool);
const hit = (p) => ['extra', 'name', 'top'].find((k) => { const b = boxes[k]; return b && p.x > b.x && p.x < b.x + b.w && p.y > b.y && p.y < b.y + b.h; });
function zoom(f, p) { const c = movable(), w = Math.min(6000, Math.max(40, c.w * f)), r = w / c.w; c.x = p.x + (c.x - p.x) * r; c.y = p.y + (c.y - p.y) * r; c.w = w; }

/** Clear a clicked patch of background from the broken-out parts. */
function addSpot(p) {
  const [width, height] = pics.paddedSize(src), q = toMask(p, { width, height });
  const x = (q.x - (width - src.width) / 2) / src.width, y = (q.y - (height - src.height) / 2) / src.height;
  if (x < 0 || y < 0 || x > 1 || y > 1) return;
  if (!sign.pic.skip && !sign.pic.paper) sign.pic.skip = 45;
  sign.pic.spots = [...sign.pic.spots, [x, y]]; rebuild();
}
let spaceDown = false, panning = null; const touches = new Map();
addEventListener('keydown', (e) => { if (e.code === 'Space' && view.matches(':hover')) { e.preventDefault(); spaceDown = true; view.classList.add('pan'); $('cursor').hidden = true; } });
addEventListener('keyup', (e) => { if (e.code === 'Space' && spaceDown) { e.preventDefault(); spaceDown = false; view.classList.remove('pan'); } });
addEventListener('blur', () => { spaceDown = false; view.classList.remove('pan'); });
const ptrs = new Map(); let drag = null, strokeDirty = false;
/** While painting, just wipe the pink away under the brush; the real work happens when the brush lifts. */
function protect() { if (marks) { marks = pics.clone(marks); const g = marks.getContext('2d'); g.globalCompositeOperation = 'destination-out'; g.drawImage(keep, 0, 0, marks.width, marks.height); } draw(); }
function strokePaint() {
  if (strokeDirty) return; strokeDirty = true;
  requestAnimationFrame(() => { strokeDirty = false; if (!drag) return; if (tool === 'cover') { draw(); return; } if (tool === 'keep') { protect(); return; } if (tool === 'rub' || tool === 'fix') buildArt(QUICK); else buildOut(QUICK); draw(); });
}
view.onpointerdown = (e) => {
  if (e.button === 1 || (e.button === 0 && spaceDown)) { e.preventDefault(); view.setPointerCapture(e.pointerId); panning = { x: e.clientX - pan.x, y: e.clientY - pan.y }; return; }
  if (e.button) return;
  view.setPointerCapture(e.pointerId); const p = at(e); ptrs.set(e.pointerId, p); touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
  // A second finger means "zoom the view", so drop the stroke the first finger started.
  if (!moving() && ptrs.size === 2) { if (drag && drag.mask) { ({ out, erase, keep, cover } = drag.before); sign.pic.escape = drag.before.escape; buildArt(); draw(); } drag = { pinch: true }; return; }
  if (tool === 'lock') { drag = { look: { x: e.clientX - pan.x, y: e.clientY - pan.y } }; return; }
  if (tool === 'spot') { if (src) drag = { spot: p }; return; }
  if (moving()) { if (ptrs.size === 1) { const k = tool === 'move' && hit(p); drag = { obj: k ? sign.words[k] : movable(), words: !!k, p }; if (drag.obj) Object.assign(drag, { ox: drag.obj.x, oy: drag.obj.y }); } return; }
  if (!src || drag) return;
  clearTimeout(finishTimer);
  const before = { out, erase, keep, cover, escape: sign.pic.escape }, fresh = (m) => (m ? pics.clone(m) : pics.newMask(src)); let mask;
  if (tool === 'out' || tool === 'in') { mask = out = fresh(out); if (tool === 'out') sign.pic.escape = 'paint'; }
  else if (tool === 'keep') mask = keep = fresh(keep);
  else if (tool === 'cover') mask = cover = fresh(cover);
  else mask = erase = fresh(erase);
  // Restore undoes covering up as well as rubbing out.
  const also = tool === 'fix' && cover ? (cover = fresh(cover)) : null;
  drag = { mask, also, p, id: e.pointerId, before }; dab(mask, p, p, adds()); if (also) dab(also, p, p, false); strokePaint();
};
view.onpointermove = (e) => {
  if (panning) { pan = { x: e.clientX - panning.x, y: e.clientY - panning.y }; draw(); return; }
  if (drag && drag.pinch) {
    if (touches.size < 2 || !touches.has(e.pointerId)) return;
    const middle = () => { const [a, b] = [...touches.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.max(5, Math.hypot(a.x - b.x, a.y - b.y)) }; };
    const m0 = middle(); touches.set(e.pointerId, { x: e.clientX, y: e.clientY }); const m1 = middle();
    pan.x += m1.x - m0.x; pan.y += m1.y - m0.y; setZoom(zoomBy * m1.d / m0.d, m1); return;
  }
  if (drag && drag.look) { pan = { x: e.clientX - drag.look.x, y: e.clientY - drag.look.y }; draw(); return; }
  if (tool === 'spot' || tool === 'lock' || spaceDown) return;
  const p = at(e);
  if (!moving()) { const d = $('brush').value * fitW / W, c = $('cursor'); c.hidden = false; Object.assign(c.style, { left: `${e.clientX}px`, top: `${e.clientY}px`, width: `${d}px`, height: `${d}px` }); }
  else if (!drag) view.style.cursor = movable() || (tool === 'move' && hit(p)) ? 'move' : 'default';
  if (!ptrs.has(e.pointerId)) return;
  if (moving() && ptrs.size === 2 && movable()) {
    const [a, b] = [...ptrs.values()], before = Math.hypot(a.x - b.x, a.y - b.y), mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    ptrs.set(e.pointerId, p); const [c, d] = [...ptrs.values()];
    if (before > 5) zoom(Math.hypot(c.x - d.x, c.y - d.y) / before, mid);
    drag = { obj: null }; draw(); return;
  }
  ptrs.set(e.pointerId, p);
  if (!drag) return;
  if (drag.mask) { if (e.pointerId !== drag.id) return; dab(drag.mask, drag.p, p, adds()); if (drag.also) dab(drag.also, drag.p, p, false); drag.p = p; strokePaint(); return; }
  if (!drag.obj) return;
  drag.obj.x = drag.ox + p.x - drag.p.x; drag.obj.y = drag.oy + p.y - drag.p.y;
  if (drag.obj === sign.words.extra) sign.words.extra.place = 'free';
  if (drag.words && Math.abs(drag.obj.x - W / 2) < 14) drag.obj.x = W / 2;
  draw();
};
view.onpointerup = view.onpointercancel = (e) => {
  panning = null; ptrs.delete(e.pointerId); touches.delete(e.pointerId);
  if (drag && drag.spot && e.type === 'pointerup') addSpot(drag.spot);
  if (!ptrs.size && drag) {
    if (drag.mask && (tool === 'keep' || tool === 'cover' || drag.also)) { drag = null; rebuild(); } else if (drag.mask) { if (tool === 'rub' || tool === 'fix') buildArt(QUICK); else buildOut(QUICK); draw(); if (sign.pic.cutW) finishTimer = setTimeout(() => { buildArt(); draw(); }, 350); } drag = null; commit(); sync(); } };
view.onpointerleave = () => { $('cursor').hidden = true; };
let wheelTimer;
view.addEventListener('wheel', (e) => {
  if (!moving() || e.ctrlKey) { e.preventDefault(); setZoom(zoomBy * Math.exp(-e.deltaY * (e.ctrlKey ? 0.006 : 0.002)), { x: e.clientX, y: e.clientY }); return; }
  if (!movable()) return; e.preventDefault(); zoom(Math.exp(-e.deltaY * 0.0012), at(e)); draw(); clearTimeout(wheelTimer); wheelTimer = setTimeout(() => { commit(); sync(); }, 300); }, { passive: false });

// ---- Settings panel
const get = (path) => path.split('.').reduce((o, k) => o[k], sign);
const set = (path, v) => { const ks = path.split('.'), k = ks.pop(); ks.reduce((o, x) => o[x], sign)[k] = v; };
const syncs = [];
function sync() { syncs.forEach((f) => f()); }
const effect = { draw, process: rebuildSoon, art: () => { clearTimeout(artTimer); artTimer = setTimeout(() => { buildArt(); draw(); }, 60); } };
let artTimer, finishTimer; // finishTimer: redraw the outline at full quality once painting pauses

function control(label, type, path, o = {}) {
  let input, output; const uid = `c-${path}`;
  if (type === 'select') input = el('select', {}, ...o.options.map(([v, t]) => el('option', { value: v, textContent: t })));
  else if (type === 'words') input = el('textarea', { rows: o.rows || 1 });
  else { input = el('input', { type }); if (type === 'range') { input.min = o.min; input.max = o.max; input.step = o.step || 1; output = el('output'); } if (type === 'color') input.setAttribute('list', 'paints'); }
  input.id = uid;
  const lab = el('label', { textContent: label, htmlFor: uid });
  const row = type === 'checkbox' ? el('div', { className: 'row check' }, input, lab) : el('div', { className: 'row' }, lab, input, ...(output ? [output] : []));
  const show = () => { if (output) output.textContent = Math.round(input.value * 10) / 10; };
  input.oninput = () => { set(path, type === 'checkbox' ? input.checked : type === 'range' ? Number(input.value) : input.value); show(); visibility(); (effect[o.on] || draw)(); };
  input.onchange = commit;
  syncs.push(() => { if (type === 'checkbox') input.checked = get(path); else input.value = get(path); show(); });
  if (o.when) shows.push([row, o.when]);
  return row;
}
let skipTimer;
$('skip').oninput = () => { sign.pic.skip = Number($('skip').value); clearTimeout(skipTimer); skipTimer = setTimeout(() => { buildKeyed(); buildFree(); draw(); }, 90); };
$('skip').onchange = commit;
syncs.push(() => { $('skip').value = sign.pic.skip; });
const shows = [];
function visibility() { shows.forEach(([r, w]) => { r.hidden = !w(sign); }); }
syncs.push(visibility, () => { document.querySelector('[data-tool=back]').hidden = !back; if (tool === 'back' && !back) setTool(resting()); });
const section = (name, open, ...kids) => { const d = el('details', { open }, el('summary', { textContent: name }), el('div', {}, ...kids)); $('panel').append(d); };
const btn = (t, fn) => el('button', { type: 'button', textContent: t, onclick: fn });
const range = (l, p, min, max, o) => control(l, 'range', p, { min, max, ...o });
const color = (l, p, o) => control(l, 'color', p, o);
const act = (fn) => () => { if (!src) return hint('Choose a picture first.'); fn(); draw(); commit(); sync(); };

function buildPanel() {
  const styles = el('div', { id: 'styles' });
  for (const k in STYLES) {
    const sample = applyStyle(newSign(), k); sample.words.top.text = 'Brewery'; sample.words.name.text = 'The Pub';
    styles.append(el('button', { type: 'button', onclick: () => { sign = applyStyle(sign, k); draw(); commit(); sync(); } }, renderToCanvas(sample, null, 150), k));
  }
  section('Style', true, el('p', { className: 'note', textContent: 'Changes the colours and layout. Your words and picture stay.' }), styles,
    el('h3', { textContent: 'Randomise' }), el('p', { className: 'note', textContent: 'Keep pressing until something looks right. Undo steps back.' }),
    el('div', { className: 'buttons' }, ...[['Everything', ['colours', 'shapes', 'lettering']], ['Colours', ['colours']], ['Shapes', ['shapes']], ['Lettering', ['lettering']]].map(([name, what]) => {
      const b = btn(name, () => { const before = sign.pic.cutC; sign = shuffle(sign, what); if (before !== sign.pic.cutC) buildArt(); draw(); commit(); sync(); });
      if (what.length > 1) b.className = 'main'; b.dataset.shuffle = what.length > 1 ? 'all' : what[0]; return b;
    })));

  const wordy = (k, label, rows) => {
    const p = `words.${k}`, any = (s) => s.words[k].text.trim(), outlined = (s) => any(s) && s.words[k].outlineW > 0, shaded = (s) => any(s) && s.words[k].shadow !== 'none';
    return [control(label, 'words', `${p}.text`, { rows }),
      control('Lettering', 'select', `${p}.font`, { options: FONTS.map(([i, n]) => [i, n]), when: any }),
      range('Size', `${p}.size`, 24, 260, { when: any }), range('Letter gap', `${p}.spacing`, -5, 40, { when: any }), color('Colour', `${p}.color`, { when: any }),
      range('Outline', `${p}.outlineW`, 0, 14, { step: 0.5, when: any }), color('Outline colour', `${p}.outlineC`, { when: outlined }),
      control('Shadow', 'select', `${p}.shadow`, { options: [['none', 'None'], ['drop', 'Hard drop'], ['block', 'Solid block']], when: any }),
      color('Shadow colour', `${p}.shadowC`, { when: shaded }), range('Shadow across', `${p}.dx`, -25, 25, { when: shaded }), range('Shadow down', `${p}.dy`, -25, 25, { when: shaded })];
  };
  section('Words', true, el('h3', { textContent: 'Brewery' }), ...wordy('top', 'Words'), el('h3', { textContent: 'Pub name' }), ...wordy('name', 'Words', 2),
    el('h3', { textContent: 'Little extra' }), el('p', { className: 'note', textContent: 'For a small “The”, “Inn” or “Est. 1843”. Drag it anywhere.' }), ...wordy('extra', 'Words'),
    control('Backing', 'select', 'words.extra.back', { on: 'place', when: (s) => s.words.extra.text.trim(), options: [['none', 'None'], ['panel', 'Panel joined to the frame'], ['arch', 'Arch joined to the frame'], ['plaque', 'Loose plaque']] }),
    control('Position', 'select', 'words.extra.place', { when: (s) => s.words.extra.text.trim() && s.words.extra.back !== 'none', options: [['left', 'Left'], ['middle', 'Middle'], ['right', 'Right'], ['free', 'Where I dragged it']] }));

  const pic = (s) => !!src;
  section('Picture', true,
    el('div', { className: 'buttons' }, btn('Choose picture', () => showLibrary()), btn('Fill frame', act(() => fit('fill'))), btn('Fit inside', act(() => fit('fit'))), btn('Flip', act(() => { sign.pic.flip = !sign.pic.flip; }))),
    range('Size', 'pic.w', 40, 3000, { when: pic }), range('Tilt', 'pic.rot', -180, 180, { when: pic }),
    range('Remove paper', 'pic.paper', 0, 160, { on: 'process' }),
    control('Only from the edges inwards', 'checkbox', 'pic.edgesOnly', { on: 'process', when: (s) => s.pic.paper > 0 }),
    control('Flat colours', 'select', 'pic.flat', { on: 'flat', options: [[0, 'Off'], ...[3, 4, 5, 6, 8, 10, 14, 20].map((n) => [n, `${n} colours`])] }),
    range('Colour strength', 'pic.sat', 0, 250, { on: 'process' }), range('Contrast', 'pic.contrast', 50, 250, { on: 'process' }),
    control('Repaint in three colours', 'checkbox', 'pic.recolor', { on: 'process' }),
    ...[['Darks', 'dark'], ['Middles', 'mid'], ['Lights', 'light']].map(([l, k]) => color(l, `pic.${k}`, { on: 'process', when: (s) => s.pic.recolor })),
    range('Cut-out outline', 'pic.cutW', 0, 14, { step: 0.5, on: 'art' }), color('Outline colour', 'pic.cutC', { on: 'art', when: (s) => s.pic.cutW > 0 }),
    control('Outline inside the frame too', 'checkbox', 'pic.cutIn', { on: 'art', when: (s) => s.pic.cutW > 0 }),
    range('Smooth edges', 'pic.smooth', 0, 12, { step: 0.5, on: 'art', when: (s) => s.pic.cutW > 0 || (s.pic.skip > 0 && s.pic.escape !== 'none') }),
    control('Break out', 'select', 'pic.escape', { on: 'art', options: [['none', 'Keep inside frame'], ['paint', 'Only painted parts'], ['all', 'Whole picture']] }));

  const behind = () => !!back, backAct = (fn) => () => { fn(); draw(); commit(); sync(); };
  const extras = el('div', { className: 'buttons' }, btn('Flip', backAct(() => { sign.backdrop.flip = !sign.backdrop.flip; })), btn('Remove backdrop', backAct(() => { back = backBlob = null; })));
  shows.push([extras, behind]);
  section('Backdrop', true, el('p', { className: 'note', textContent: 'A second picture behind the first, such as a landscape or a sky.' }),
    el('div', { className: 'buttons' }, btn('Choose backdrop', () => showLibrary('backdrop'))), extras,
    range('Size', 'backdrop.w', 40, 3000, { when: behind }), range('Tilt', 'backdrop.rot', -180, 180, { when: behind }));
  section('Frame', false,
    control('Shape', 'select', 'frame.shape', { options: [['rect', 'Rectangle'], ['arch', 'Arch'], ['circle', 'Circle'], ['oval', 'Oval']] }),
    range('Top', 'frame.top', 0, 700), range('Bottom', 'frame.bottom', 700, H), range('Sides', 'frame.side', 0, 350),
    range('Border', 'frame.w', 0, 30), color('Border colour', 'frame.color', { when: (s) => s.frame.w > 0 }),
    control('Behind picture', 'select', 'frame.fill', { options: [['flat', 'Flat colour'], ['gradient', 'Fade'], ['rays', 'Sunburst']] }),
    color('Colour', 'frame.c1'), color('Second colour', 'frame.c2', { when: (s) => s.frame.fill !== 'flat' }));
  section('Board', false,
    control('Shape', 'select', 'board.shape', { options: [['rect', 'Rectangle'], ['arch', 'Arched top']] }), color('Colour', 'board.color'),
    range('Wooden edge', 'board.edgeW', 0, 90), color('Edge colour', 'board.edgeC', { when: (s) => s.board.edgeW > 0 }),
    control('Thin line round the board', 'checkbox', 'line.on'), color('Line colour', 'line.color', { when: (s) => s.line.on }), range('Line width', 'line.w', 1, 14, { when: (s) => s.line.on }), range('Line inset', 'line.inset', 0, 80, { when: (s) => s.line.on }),
    control('Coloured band at the top', 'checkbox', 'band.on'), color('Band colour', 'band.color', { when: (s) => s.band.on }), range('Band height', 'band.h', 60, 400, { when: (s) => s.band.on }));
}
// A new backing starts in its usual spot: panels in the corner, arches in the middle.
effect.place = () => { const t = sign.words.extra; t.place = t.back === 'arch' ? 'middle' : 'left'; draw(); sync(); };
effect.flat = () => { sign.pic.flat = Number(sign.pic.flat); rebuildSoon(); };

// ---- Signs and versions
let thumbs = [];
function thumb(blob) { const u = URL.createObjectURL(blob); thumbs.push(u); return el('img', { src: u, alt: '' }); }
document.querySelectorAll('dialog').forEach((d) => { d.onclose = () => { thumbs.forEach(URL.revokeObjectURL); thumbs = []; }; });
const when = (t) => new Date(t).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' });
/** Deleting takes a second press on the same button. */
const deleter = (fn) => { const b = btn('Delete', () => { if (b.dataset.sure) fn(); else { b.dataset.sure = 1; b.textContent = 'Really delete?'; } }); b.className = 'bad'; return b; };

async function showSigns() {
  $('signsNote').textContent = '';
  await flush();
  $('signCards').replaceChildren(...(await store.listSigns()).map((r) => el('div', { className: 'card' }, thumb(r.thumb), el('strong', { textContent: title(r.data.sign) }), el('small', { textContent: r.id === id ? 'Open now' : when(r.updated) }),
    el('div', { className: 'buttons' }, btn('Download', () => download(packSign(r.data), `${file(r.data.sign)}.pubsign`)), ...(r.id === id ? [] : [btn('Open', async () => { await openSign(r); $('signs').close(); }), deleter(async () => { await store.deleteSign(r.id); showSigns(); })])))));
  if (!$('signs').open) $('signs').showModal();
}
/** Open a sign someone sent, as a new sign of your own. */
async function openFile(file) {
  try {
    if (await isBackup(file)) { await restoreBackup(file); return; }
    const data = await unpackSign(file);
    await flush(); await load(data);
    id = store.uid(); begin(); await save();
    if (data.picture) await addPicture(data.picture, title());
    if (data.backdrop) await addPicture(data.backdrop, `${title()} backdrop`);
    $('signs').close(); hint(`Opened “${title()}” as a new sign.`);
  } catch (e) { console.error(e); const m = e.message || 'That sign could not be opened.'; $('signsNote').textContent = m; hint(m); }
}
const everything = async () => { await flush(); return { signs: await store.listSigns(), versions: await store.allVersions(), pictures: await store.listPictures() }; };
async function restoreBackup(file) {
  const add = planRestore(await unpackBackup(file), await everything());
  await store.addAll(add); await showSigns();
  const some = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`, n = add.signs.length + add.versions.length + add.pictures.length;
  $('signsNote').textContent = n ? `Added ${some(add.signs.length, 'sign')}, ${some(add.versions.length, 'saved version')} and ${some(add.pictures.length, 'picture')}.` : 'Everything in that backup is already here.';
}
async function showVersions() {
  const list = await store.listVersions(id);
  $('versionCards').replaceChildren(...list.map((v) => el('div', { className: 'card' }, thumb(v.thumb), el('strong', { textContent: v.label }), el('small', { textContent: when(v.at) }),
    el('div', { className: 'buttons' }, btn('Go back to this', async () => { await keepVersion(`Before going back to “${v.label}”`); await load(v.data); setTool(resting()); rebuild(); sync(); commit(); $('versions').close(); }), deleter(async () => { await store.deleteVersion(v.id); showVersions(); })))));
  if (!list.length) $('versionCards').append(el('p', { className: 'note', textContent: 'None yet. Save one before trying something daft.' }));
  if (!$('versions').open) $('versions').showModal();
}
async function keepVersion(label) { await store.putVersion({ id: store.uid(), signId: id, at: Date.now(), label, ...await pack() }); }
$('openSigns').onclick = showSigns; $('openVersions').onclick = showVersions;
$('openFile').onclick = $('restore').onclick = () => $('signFile').click();
$('backup').onclick = async () => {
  $('backup').disabled = true; $('signsNote').textContent = 'Making your backup…';
  try { download(await packBackup(await everything()), `pub-signs-backup-${new Date().toLocaleDateString('en-CA')}.pubsigns`); $('signsNote').textContent = 'Backup downloaded. Keep it somewhere safe.'; } catch (e) { console.error(e); $('signsNote').textContent = `The backup didn’t work: ${e.message}`; }
  $('backup').disabled = false;
};
$('signFile').onchange = (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) openFile(f); };
$('newSign').onclick = async () => { await startNew(); $('signs').close(); };
$('copySign').onclick = async () => { await flush(); id = store.uid(); undo = []; redo = []; historyButtons(); await save(); $('signs').close(); hint('This is the copy. The original is in My signs.'); };
$('versionForm').onsubmit = async (e) => { e.preventDefault(); await keepVersion($('versionLabel').value.trim() || title()); $('versionLabel').value = ''; showVersions(); };

// ---- Printing
const choice = () => ({ which: $('printForm').elements.which.value, size: $('printForm').elements.size.value, how: $('printForm').elements.how.value });
function printNote() {
  const { size, how, which } = choice(), [w, h] = signSize(size), us = size[0] !== 'A', bits = [];
  $('makePng').hidden = which !== 'this'; $('makePdf').textContent = which === 'each' ? 'Download PDFs' : 'Download PDF';
  if (how === 'tiles') { const t = tile(w, h); bits.push(`${t.sheets.length} sheets of A4${which === 'this' ? '' : ' for each sign'}, ${t.pageW > t.pageH ? 'landscape' : 'portrait'}. Print at 100% (“actual size”), trim along the grey lines, and overlap by 1 cm.`); }
  if (how === 'home') { const b = bordered(size), inch = (mm) => (mm / 25.4).toFixed(1); bits.push(`Print on ${us ? size.replace('x', ' × ') + ' inch' : size} paper at 100% (“actual size”), then trim off the white. Each sign comes out ${us ? `${inch(b.w)} × ${inch(b.h)} inches` : `${Math.round(b.w / 10)} × ${Math.round(b.h / 10)} cm`}.`); }
  if (how === 'shop') bits.push(`Ask for ${us ? `${(w / 25.4).toFixed(1)} × ${(h / 25.4).toFixed(1)} inches` : size}, full bleed, trimmed. If they can’t print to the edge, choose the white border instead. Matt paper or card suits a painted sign.`);
  if (which !== 'this') bits.push('This can take a while with lots of signs.');
  if (src && which === 'this') { const dpi = Math.round(src.full[0] / (sign.pic.w / W * w / 25.4)); if (dpi < 100) bits.push(`Your picture is only ${dpi} dots per inch at this size, so it may look soft up close.`); }
  $('printNote').textContent = bits.join(' ');
}
$('printForm').onchange = printNote;
$('openPrint').onclick = () => { printNote(); $('print').showModal(); };
function download(blob, name) { const a = el('a', { href: URL.createObjectURL(blob), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }
const file = (s) => title(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'pub-sign';
const jpeg = async (c) => new Uint8Array(await (await toBlob(c, 'image/jpeg', 0.93)).arrayBuffer());

const open = () => ({ src, back, cover, picture: srcBlob, backdrop: backBlob });
/** One sign's pages, at the chosen size. from: its pictures and their files, for full detail. */
async function pagesFor(s, small, from) {
  const { size, how } = choice(), [w, h] = signSize(size), k = DPI[size] / 25.4, l = await pics.sharpen(s, small, from, w * k);
  const shaped = how === 'shop' && s.board.shape !== 'rect', full = renderToCanvas(s, l, w * k, shaped ? null : '#fff');
  if (how === 'tiles') {
    const t = tile(w, h), m = t.margin, pages = [];
    for (const p of t.sheets) {
      const c = pics.canvas(p.w * k, p.h * k); c.getContext('2d').drawImage(full, -p.x * k, -p.y * k, w * k, h * k);
      const x2 = m + p.w, y2 = m + p.h, lines = [];
      if (t.sheets.length > 1) for (const [x, y, sx, sy] of [[m, m, -1, -1], [x2, m, 1, -1], [m, y2, -1, 1], [x2, y2, 1, 1]]) lines.push([x + sx, y, x + sx * 6, y], [x, y + sy, x, y + sy * 6]);
      pages.push({ w: t.pageW, h: t.pageH, lines, images: [{ jpeg: await jpeg(c), px: c.width, py: c.height, x: m, y: m, w: p.w, h: p.h }], labels: [{ text: `${title(s)} - row ${p.row} of ${t.rows}, column ${p.col} of ${t.cols}`, x: m + 10, y: 6.5 }] });
    }
    return pages;
  }
  if (how === 'home') {
    const b = bordered(size);
    return [{ w: b.pw, h: b.ph, images: [{ jpeg: await jpeg(full), px: full.width, py: full.height, x: b.x, y: b.y, w: b.w, h: b.h }] }];
  }
  // Bleed: on a rectangle, a slightly stretched copy underneath carries each edge's own colour past the trim.
  // Other shapes get cut round their outline, so theirs follows it.
  const b = 3, c = pics.canvas((w + 2 * b) * k, (h + 2 * b) * k), g = c.getContext('2d');
  if (shaped) { const u = w * k / W; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.save(); g.translate(b * k, b * k); g.scale(u, u); drawBleed(g, s, b * W / w); g.restore(); } else g.drawImage(full, 0, 0, c.width, c.height);
  g.drawImage(full, b * k, b * k, w * k, h * k);
  return [{ w: w + 2 * b, h: h + 2 * b, images: [{ jpeg: await jpeg(c), px: c.width, py: c.height, x: 0, y: 0, w: w + 2 * b, h: h + 2 * b }] }];
}
/** Every saved sign in turn, ready to draw. */
async function eachSign(fn) {
  await flush(); const list = await store.listSigns();
  for (const [n, r] of list.entries()) {
    $('printNote').textContent = `Making ${n + 1} of ${list.length}: ${title(r.data.sign)}…`;
    const o = await unpacked(r.data); settle(ruler, o.sign); await fn(o.sign, pics.composeLayers(o.sign, o), { ...o, picture: r.data.picture, backdrop: r.data.backdrop });
  }
}
async function printAll(which) {
  const { size, how } = choice(), pages = [], files = [], names = new Set();
  await eachSign(async (s, l, from) => {
    const p = await pagesFor(s, l, from);
    if (which === 'all') { pages.push(...p); return; }
    let name = file(s); for (let n = 2; names.has(name); n++) name = `${file(s)}-${n}`;
    names.add(name); files.push([`${name}-${size}-${how}.pdf`, pdf(p)]);
  });
  if (which === 'all') download(pdf(pages), `pub-signs-${size}-${how}.pdf`); else download(await zip(files), `pub-signs-${size}-${how}.zip`);
  printNote();
}
async function busy(b, fn) { const t = b.textContent; b.disabled = true; b.textContent = 'Making it…'; await new Promise((r) => setTimeout(r, 40)); try { await fn(); } catch (e) { console.error(e); $('printNote').textContent = `That didn’t work: ${e.message}. Try a smaller size.`; } finally { b.disabled = false; b.textContent = t; } }
$('printForm').onsubmit = (e) => { e.preventDefault(); busy($('makePdf'), async () => (choice().which === 'this' ? download(pdf(await pagesFor(sign, layers(), open())), `${file()}-${choice().size}-${choice().how}.pdf`) : printAll(choice().which))); };
$('makePng').onclick = () => busy($('makePng'), async () => { const { size } = choice(), w = signSize(size)[0] * DPI[size] / 25.4; download(await toBlob(renderToCanvas(sign, await pics.sharpen(sign, layers(), open(), w), w), 'image/png'), `${file()}-${size}.png`); });

// ---- Gallery: chosen signs side by side in one PNG
const gallery = { list: [], chosen: new Set(), drawn: new Map(), turn: 0, png: null };
$('openGallery').onclick = async () => {
  await flush(); Object.assign(gallery, { list: await store.listSigns(), drawn: new Map() });
  gallery.chosen = new Set(gallery.list.map((r) => r.id));
  $('galleryCards').replaceChildren(...gallery.list.map((r) => {
    const url = URL.createObjectURL(r.thumb), box = el('input', { type: 'checkbox', checked: true });
    box.onchange = () => { if (box.checked) gallery.chosen.add(r.id); else gallery.chosen.delete(r.id); drawChosen(); };
    return el('label', { className: 'card choose' }, el('img', { src: url, alt: '', onload: () => URL.revokeObjectURL(url) }), el('span', {}, box, ` ${title(r.data.sign)}`));
  }));
  $('signs').close(); $('gallery').showModal(); drawChosen();
};
const chooseAll = (on) => { gallery.chosen = new Set(on ? gallery.list.map((r) => r.id) : []); $('galleryCards').querySelectorAll('input').forEach((b) => { b.checked = on; }); drawChosen(); };
$('galleryAll').onclick = () => chooseAll(true); $('galleryNone').onclick = () => chooseAll(false);
$('galleryBack').onchange = () => drawChosen();
/** Draw the chosen signs, keeping each one so ticking and unticking is quick. A newer choice stops an older one. */
async function drawChosen() {
  const turn = ++gallery.turn, picked = gallery.list.filter((r) => gallery.chosen.has(r.id)), say = (t) => { $('galleryNote').textContent = t; };
  gallery.png = null; $('copyGallery').disabled = $('saveGallery').disabled = true;
  if (!picked.length) { $('galleryPreview').hidden = true; say('Tick at least one sign.'); return; }
  try {
    for (const [n, r] of picked.entries()) {
      if (gallery.drawn.has(r.id)) continue;
      say(`Drawing ${n + 1} of ${picked.length}…`); await new Promise((ok) => setTimeout(ok, 20));
      const o = await unpacked(r.data); settle(ruler, o.sign);
      const c = renderToCanvas(o.sign, pics.composeLayers(o.sign, o), 700);
      if (turn !== gallery.turn) { gallery.drawn.set(r.id, c); return; }
      gallery.drawn.set(r.id, c);
    }
    const png = await toBlob(drawGallery(picked.map((r) => gallery.drawn.get(r.id)), $('galleryBack').value), 'image/png');
    if (turn !== gallery.turn) return;
    const url = URL.createObjectURL(png), { cols, rows } = gridFor(picked.length);
    Object.assign($('galleryPreview'), { src: url, hidden: false, onload: () => URL.revokeObjectURL(url) });
    gallery.png = png; $('copyGallery').disabled = $('saveGallery').disabled = false; say(`${picked.length} sign${picked.length === 1 ? '' : 's'}, ${cols} × ${rows}.`);
  } catch (e) { console.error(e); if (turn === gallery.turn) say(`That didn’t work: ${e.message}`); }
}
$('copyGallery').onclick = async () => {
  try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': gallery.png })]); $('galleryNote').textContent = 'Copied. Paste it anywhere.'; } catch (e) { console.error(e); $('galleryNote').textContent = 'This browser wouldn’t copy it. Use Download PNG instead.'; }
};
$('saveGallery').onclick = () => download(gallery.png, 'pub-signs-gallery.png');
$('gallery').addEventListener('close', () => { gallery.turn++; gallery.drawn = new Map(); gallery.png = null; $('galleryPreview').hidden = true; });

// ---- Start
$('undo').onclick = () => { commit(); step(undo, redo); }; $('redo').onclick = () => { commit(); step(redo, undo); };
addEventListener('keydown', (e) => {
  if (!(e.ctrlKey || e.metaKey) || e.target.matches('textarea, input:not([type=range]):not([type=checkbox])') || document.querySelector('dialog[open]')) return;
  const k = e.key.toLowerCase(); if (k === 'z' || k === 'y') { e.preventDefault(); (k === 'y' || e.shiftKey ? $('redo') : $('undo')).click(); }
});
new ResizeObserver(draw).observe(stage);
addEventListener('visibilitychange', () => { if (document.hidden && saveTimer) save(); });

await Promise.allSettled(FONTS.map(([f, , w]) => document.fonts.load(`${w} 40px "${f}"`)));
buildPanel();
navigator.storage?.persist?.();
try {
  const lastId = localStorage.getItem('pub-sign:last'), rec = (lastId && await store.getSign(lastId)) || (await store.listSigns())[0];
  if (rec) await openSign(rec); else await startNew();
  await adoptOldPictures();
} catch (e) { console.error(e); id = store.uid(); begin(); $('status').textContent = `Can’t save here: ${e.message}`; }
