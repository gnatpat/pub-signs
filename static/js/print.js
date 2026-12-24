// Paper sizes in mm, the taped-together layout, and a small PDF writer.
const RATIO = 1.414; // height over width of a sign
export const SIZES = { A4: [210, 297], A3: [297, 420], A2: [420, 594], A1: [594, 841], '11x17': [279.4, 431.8], '18x24': [457.2, 609.6] };
export const DPI = { A4: 300, A3: 300, A2: 200, A1: 150, '11x17': 300, '18x24': 200 };
/** White border, in mm, for printers that cannot reach the edge. Staples needs 0.24 in (6.1 mm). */
export const BORDER = 6.5;
/** Where a sign goes on its paper with a white border all round: as big as fits, in the middle. */
export function bordered(size) {
  const [pw, ph] = SIZES[size], w = Math.min(pw - 2 * BORDER, (ph - 2 * BORDER) / RATIO), h = w * RATIO;
  return { pw, ph, w, h, x: (pw - w) / 2, y: (ph - h) / 2 };
}
/** The finished sign's size in mm. A sizes match its shape; US paper does not, so there it is the bordered size. */
export function signSize(size) { if (size[0] === 'A') return SIZES[size]; const { w, h } = bordered(size); return [w, h]; }
const MARGIN = 10, OVERLAP = 10;

/** Fewest A4 sheets covering w×h mm. Neighbouring sheets repeat a strip for gluing. */
export function tile(w, h) {
  const plan = (pw, ph) => {
    const iw = pw - 2 * MARGIN, ih = ph - 2 * MARGIN;
    const count = (len, inner) => Math.max(1, Math.ceil((len - OVERLAP) / (inner - OVERLAP) - 1e-9));
    const cols = count(w, iw), rows = count(h, ih), sheets = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const x = c * (iw - OVERLAP), y = r * (ih - OVERLAP);
      sheets.push({ row: r + 1, col: c + 1, x, y, w: Math.min(iw, w - x), h: Math.min(ih, h - y) });
    }
    return { pageW: pw, pageH: ph, cols, rows, sheets, margin: MARGIN, overlap: OVERLAP };
  };
  const a = plan(210, 297), b = plan(297, 210);
  return b.sheets.length < a.sheets.length ? b : a;
}

const PT = 72 / 25.4;
/**
 * pages: [{w, h (mm), images: [{jpeg: Uint8Array, px, py, x, y, w, h}], labels: [{text, x, y}], lines: [[x1,y1,x2,y2]]}]
 * Positions are mm from the top left.
 */
export function pdf(pages) {
  const enc = new TextEncoder(), parts = [], offs = []; let len = 0;
  const put = (v) => { const u = typeof v === 'string' ? enc.encode(v) : v; parts.push(u); len += u.length; };
  const obj = (id, dict, stream) => {
    offs[id] = len; put(`${id} 0 obj\n`);
    if (stream) { put(`<< ${dict} /Length ${stream.length} >>\nstream\n`); put(stream); put('\nendstream'); } else put(`<< ${dict} >>`);
    put('\nendobj\n');
  };
  put('%PDF-1.4\n');
  let next = 4; const kids = [], n = (v) => (v * PT).toFixed(3);
  for (const p of pages) {
    let ops = ''; const names = [];
    p.images.forEach((im, i) => {
      const id = next++; names.push(`/I${i} ${id} 0 R`);
      obj(id, `/Type /XObject /Subtype /Image /Width ${im.px} /Height ${im.py} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`, im.jpeg);
      ops += `q ${n(im.w)} 0 0 ${n(im.h)} ${n(im.x)} ${n(p.h - im.y - im.h)} cm /I${i} Do Q\n`;
    });
    if (p.lines && p.lines.length) { ops += '0.4 w 0.45 G\n'; for (const [a, b, c, d] of p.lines) ops += `${n(a)} ${n(p.h - b)} m ${n(c)} ${n(p.h - d)} l S\n`; }
    for (const l of p.labels || []) ops += `BT /F 8 Tf 0.3 g ${n(l.x)} ${n(p.h - l.y)} Td (${l.text.replace(/[^\x20-\x7e]/g, '?').replace(/([\\()])/g, '\\$1')}) Tj ET\n`;
    const content = next++, page = next++; kids.push(page);
    obj(content, '', enc.encode(ops));
    obj(page, `/Type /Page /Parent 2 0 R /MediaBox [0 0 ${n(p.w)} ${n(p.h)}] /Contents ${content} 0 R /Resources << /XObject << ${names.join(' ')} >> /Font << /F 3 0 R >> >>`);
  }
  obj(1, '/Type /Catalog /Pages 2 0 R');
  obj(2, `/Type /Pages /Count ${kids.length} /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}]`);
  obj(3, '/Type /Font /Subtype /Type1 /BaseFont /Helvetica');
  const xref = len;
  put(`xref\n0 ${next}\n0000000000 65535 f \n`);
  for (let i = 1; i < next; i++) put(`${String(offs[i]).padStart(10, '0')} 00000 n \n`);
  put(`trailer\n<< /Size ${next} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts, { type: 'application/pdf' });
}
