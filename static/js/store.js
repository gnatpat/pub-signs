// signs: {id, updated, thumb, data}   versions: {id, signId, at, label, thumb, data}
// pictures: {id: hash of the file, name, added, blob, thumb}
// data: {sign, picture: Blob|null, and the painted masks erase, out, keep, cover: Blob|null, backdrop: Blob|null}
let opening;
const open = () => opening ||= new Promise((ok, no) => {
  const r = indexedDB.open('pub-sign', 2);
  r.onupgradeneeded = (e) => {
    if (e.oldVersion < 1) { r.result.createObjectStore('signs', { keyPath: 'id' }); r.result.createObjectStore('versions', { keyPath: 'id' }).createIndex('signId', 'signId'); }
    if (e.oldVersion < 2) r.result.createObjectStore('pictures', { keyPath: 'id' });
  };
  r.onblocked = () => no(new Error('close other tabs with the sign maker open, then reload'));
  r.onsuccess = () => { r.result.onversionchange = () => r.result.close(); ok(r.result); }; r.onerror = () => no(r.error);
});
async function tx(stores, mode, fn) {
  const db = await open();
  return new Promise((ok, no) => {
    const t = db.transaction(stores, mode), q = fn(t);
    t.oncomplete = () => ok(q && q.result); t.onerror = t.onabort = () => no(t.error);
  });
}
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
export const listSigns = async () => (await tx(['signs'], 'readonly', (t) => t.objectStore('signs').getAll())).sort((a, b) => b.updated - a.updated);
export const getSign = (id) => tx(['signs'], 'readonly', (t) => t.objectStore('signs').get(id));
export const putSign = (rec) => tx(['signs'], 'readwrite', (t) => t.objectStore('signs').put(rec));
export const listVersions = async (id) => (await tx(['versions'], 'readonly', (t) => t.objectStore('versions').index('signId').getAll(id))).sort((a, b) => b.at - a.at);
export const allVersions = () => tx(['versions'], 'readonly', (t) => t.objectStore('versions').getAll());
/** Add a whole restored backup, or none of it if anything fails. */
export const addAll = ({ signs, versions, pictures }) => tx(['signs', 'versions', 'pictures'], 'readwrite', (t) => {
  for (const [name, list] of Object.entries({ signs, versions, pictures })) for (const r of list) t.objectStore(name).put(r);
});
export const putVersion = (rec) => tx(['versions'], 'readwrite', (t) => t.objectStore('versions').put(rec));
export const deleteVersion = (id) => tx(['versions'], 'readwrite', (t) => t.objectStore('versions').delete(id));
export const listPictures = async () => (await tx(['pictures'], 'readonly', (t) => t.objectStore('pictures').getAll())).sort((a, b) => b.added - a.added);
export const getPicture = (id) => tx(['pictures'], 'readonly', (t) => t.objectStore('pictures').get(id));
export const putPicture = (rec) => tx(['pictures'], 'readwrite', (t) => t.objectStore('pictures').put(rec));
export const deletePicture = (id) => tx(['pictures'], 'readwrite', (t) => t.objectStore('pictures').delete(id));
export const deleteSign = (id) => tx(['signs', 'versions'], 'readwrite', (t) => {
  t.objectStore('signs').delete(id);
  const c = t.objectStore('versions').index('signId').openCursor(IDBKeyRange.only(id));
  c.onsuccess = () => { if (c.result) { c.result.delete(); c.result.continue(); } };
});
