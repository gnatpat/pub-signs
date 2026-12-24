// A .pubsign file is one sign with its picture and brushwork, ready to edit anywhere.
// Layout: 8-byte tag, 4-byte header length, JSON header {sign, blobs: [[key, type, size]…]}, then the blobs in order.
import { newSign, merge } from './sign.js';

/** The files a sign's data may hold, besides its settings. */
export const DATA_FILES = ['picture', 'erase', 'out', 'keep', 'cover', 'backdrop'];
const TAG = 'PUBSIGN1', KEYS = DATA_FILES;

export function packSign(data) {
  const held = KEYS.filter((k) => data[k]);
  const head = new TextEncoder().encode(JSON.stringify({ sign: data.sign, blobs: held.map((k) => [k, data[k].type, data[k].size]) }));
  const size = new DataView(new ArrayBuffer(4)); size.setUint32(0, head.length);
  return new Blob([TAG, size.buffer, head, ...held.map((k) => data[k])], { type: 'application/octet-stream' });
}

/** Keep only settings we know, of the right kind: the file may be from anyone. */
function known(base, v) {
  const out = {};
  for (const k in base) {
    const a = base[k], b = v?.[k];
    if (b === undefined || b === null || typeof a !== typeof b || Array.isArray(a) !== Array.isArray(b)) continue;
    out[k] = Array.isArray(a) || typeof a !== 'object' ? b : known(a, b);
  }
  return out;
}

/** Settings from a file, made safe to use. files: the sign's pictures and masks. */
export function cleanSign(from, files) {
  const sign = known(newSign(), from), whole = merge(newSign(), sign), p = whole.pic;
  if (files.out && sign.pic?.skip === undefined) p.skip = 0; // as when opening an old sign
  p.flat = Math.min(20, Math.max(0, p.flat));
  p.spots = p.spots.filter((s) => Array.isArray(s) && s.length === 2 && s.every(Number.isFinite)).slice(0, 200);
  return whole;
}

export async function unpackSign(file) {
  if (await file.slice(0, 8).text() !== TAG) throw new Error('That isn’t a pub sign file.');
  try {
    const n = new DataView(await file.slice(8, 12).arrayBuffer()).getUint32(0), head = JSON.parse(await file.slice(12, 12 + n).text());
    const data = { picture: null, erase: null, out: null, keep: null, cover: null, backdrop: null }; let at = 12 + n;
    for (const [k, type, size] of head.blobs) {
      if (!KEYS.includes(k) || !(size > 0) || at + size > file.size) throw new Error('bad blob');
      data[k] = file.slice(at, at + size, type); at += size;
    }
    data.sign = cleanSign(head.sign, data);
    return data;
  } catch (e) { throw new Error('That sign file is damaged or incomplete.', { cause: e }); }
}
