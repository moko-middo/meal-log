// 端末内の保存（IndexedDB）
const open = () => new Promise((ok, ng) => {
  const r = indexedDB.open("meal-log", 1);
  r.onupgradeneeded = () => r.result.createObjectStore("kv");
  r.onsuccess = () => ok(r.result);
  r.onerror = () => ng(r.error);
});
let dbp;
async function run(mode, fn) {
  const db = await (dbp ??= open());
  return new Promise((ok, ng) => {
    const tx = db.transaction("kv", mode);
    const r = fn(tx.objectStore("kv"));
    tx.oncomplete = () => ok(r.result);
    tx.onerror = tx.onabort = () => ng(tx.error);
  });
}
export const load = (k) => run("readonly", (s) => s.get(k));
export const save = (k, v) => run("readwrite", (s) => (v === undefined ? s.delete(k) : s.put(v, k)));
