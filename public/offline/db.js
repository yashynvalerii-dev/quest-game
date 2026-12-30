// A tiny key-value store on IndexedDB (the Radar Fox scheme: one database, a store per kind of record) for what a
// game needs without a connection: the game pack (quest + area) now, the player's game state with the real player
// (Э3). Without IndexedDB (old browser, private mode, tests) it falls back to memory — the game still runs.
const DB = 'QuestGameDB';
const VERSION = 2; // 2: 'sounds' — the player's own notification sounds (D-107)
const STORES = ['packs', 'games', 'sounds'];

function request(r) {
  return new Promise((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
}

export function memoryStore() {
  const m = new Map();
  return {
    get: async key => (m.has(key) ? structuredClone(m.get(key)) : null),
    set: async (key, value) => { m.set(key, structuredClone(value)); },
    del: async key => { m.delete(key); },
    all: async () => [...m.values()].map(v => structuredClone(v)),
  };
}

let opening = null;
function open(idb) {
  return (opening ??= new Promise((resolve, reject) => {
    const r = idb.open(DB, VERSION);
    r.onupgradeneeded = () => { for (const s of STORES) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s); };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => { opening = null; reject(r.error); };
  }));
}

/** store name: 'packs' | 'games' | 'sounds'. idb is injectable for tests. */
export function openStore(name, {idb = globalThis.indexedDB} = {}) {
  if (!STORES.includes(name)) throw new Error(`unknown store ${name}`);
  if (!idb) return memoryStore();
  const run = async (mode, fn) => {
    const db = await open(idb);
    const tx = db.transaction(name, mode);
    const out = await request(fn(tx.objectStore(name)));
    return out;
  };
  return {
    get: async key => (await run('readonly', s => s.get(key))) ?? null,
    set: (key, value) => run('readwrite', s => s.put(value, key)),
    del: key => run('readwrite', s => s.delete(key)),
    all: () => run('readonly', s => s.getAll()),
  };
}
