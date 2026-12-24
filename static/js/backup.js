// A .pubsigns backup: every sign, saved version and library picture in one file. Also a small zip writer.
// Layout: 8-byte tag, 4-byte header length, JSON header, then the files. In the header a file is {$file: n},
// and each distinct file is stored once, however many versions share it.
import { cleanSign, DATA_FILES } from './signfile.js';

const TAG = 'PUBBACK1';
const hash = async (blob) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()))].map((b) => b.toString(16).padStart(2, '0')).join('');

/** all: {signs, versions, pictures}, as they are in the store. */
export async function packBackup(all) {
  const files = [], known = new Map();
  const walk = async (v) => {
    if (v instanceof Blob) { const k = `${v.type} ${await hash(v)}`; if (!known.has(k)) { known.set(k, files.length); files.push(v); } return { $file: known.get(k) }; }
    if (Array.isArray(v)) { const out = []; for (const x of v) out.push(await walk(x)); return out; }
    if (v && typeof v === 'object') { const out = {}; for (const k in v) out[k] = await walk(v[k]); return out; }
    return v;
  };
  const body = await walk(all), head = new TextEncoder().encode(JSON.stringify({ ...body, files: files.map((f) => [f.type, f.size]) }));
  const size = new DataView(new ArrayBuffer(4)); size.setUint32(0, head.length);
  return new Blob([TAG, size.buffer, head, ...files], { type: 'application/octet-stream' });
}

export const isBackup = async (file) => await file.slice(0, 8).text() === TAG;

export async function unpackBackup(file) {
  try {
    const n = new DataView(await file.slice(8, 12).arrayBuffer()).getUint32(0), head = JSON.parse(await file.slice(12, 12 + n).text());
    let at = 12 + n;
    const files = head.files.map(([type, size]) => { if (!(size >= 0) || at + size > file.size) throw new Error('cut short'); const f = file.slice(at, at + size, type); at += size; return f; });
    const need = (r) => { const f = files[r?.$file]; if (!f) throw new Error('missing file'); return f; };
    const data = (d) => { const out = {}; for (const k of DATA_FILES) out[k] = d[k] ? need(d[k]) : null; out.sign = cleanSign(d.sign, out); return out; };
    const time = (t) => (Number.isFinite(t) ? t : 0);
    return {
      signs: head.signs.map((s) => ({ id: String(s.id), updated: time(s.updated), thumb: need(s.thumb), data: data(s.data) })),
      versions: head.versions.map((v) => ({ id: String(v.id), signId: String(v.signId), at: time(v.at), label: String(v.label), thumb: need(v.thumb), data: data(v.data) })),
      pictures: head.pictures.map((p) => ({ id: String(p.id), name: String(p.name), added: time(p.added), blob: need(p.blob), thumb: need(p.thumb) })),
    };
  } catch (e) { throw new Error('That backup is damaged or incomplete.', { cause: e }); }
}

/**
 * What to add so that nothing already here is replaced. have: {signs, versions, pictures} in the store now.
 * A sign that has changed since the backup comes back as a separate copy, with its versions.
 */
export function planRestore(backup, have) {
  const here = new Map(have.signs.map((s) => [s.id, s.updated])), versions = new Set(have.versions.map((v) => v.id)), pictures = new Set(have.pictures.map((p) => p.id));
  const add = { signs: [], versions: [], pictures: backup.pictures.filter((p) => !pictures.has(p.id)) }, copies = new Map();
  for (const s of backup.signs) {
    if (!here.has(s.id)) { add.signs.push(s); continue; }
    if (here.get(s.id) === s.updated) continue;
    const id = `${s.id}-${s.updated}`; copies.set(s.id, id);
    if (!here.has(id)) add.signs.push({ ...s, id });
  }
  for (const v of backup.versions) {
    const to = copies.get(v.signId), w = to ? { ...v, id: `${v.id}-${to}`, signId: to } : v;
    if (!versions.has(w.id)) add.versions.push(w);
  }
  return add;
}

const CRC = new Uint32Array(256).map((_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
/** Zip files up without squeezing them (PDFs of JPEGs do not get smaller). files: [[name, Blob]…] */
export async function zip(files) {
  const parts = [], index = []; let at = 0;
  for (const [name, blob] of files) {
    const bytes = new Uint8Array(await blob.arrayBuffer()), n = new TextEncoder().encode(name); let c = ~0;
    for (const b of bytes) c = CRC[(c ^ b) & 255] ^ (c >>> 8);
    const about = (central) => {
      const v = new DataView(new ArrayBuffer(central ? 46 : 30)), o = central ? 2 : 0;
      v.setUint32(0, central ? 0x02014b50 : 0x04034b50, true); if (central) v.setUint16(4, 20, true);
      v.setUint16(4 + o, 20, true); v.setUint16(6 + o, 0x800, true); v.setUint16(12 + o, 0x21, true); // UTF-8 name; 1 Jan 1980
      v.setUint32(14 + o, ~c >>> 0, true); v.setUint32(18 + o, bytes.length, true); v.setUint32(22 + o, bytes.length, true); v.setUint16(26 + o, n.length, true);
      if (central) v.setUint32(42, at, true);
      return v.buffer;
    };
    parts.push(about(false), n, bytes); index.push(about(true), n); at += 30 + n.length + bytes.length;
  }
  const size = index.reduce((t, p) => t + p.byteLength, 0), end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, size, true); end.setUint32(16, at, true);
  return new Blob([...parts, ...index, end.buffer], { type: 'application/zip' });
}
