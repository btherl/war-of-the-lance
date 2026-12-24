// The browser's own storage (IndexedDB) for the save disk the game writes to (the three
// game disks come from the site; earlier versions kept the player's own here, as
// 'disk1'–'disk3', now unused), and the game records (JSON, as bytes: 'record', this game's,
// and 'record-previous', the last session's).

const DB = 'war-of-the-lance';
const STORE = 'disks';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function getDisk(key: string): Promise<Uint8Array | undefined> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const req = db.transaction(STORE).objectStore(STORE).get(key);
    req.onsuccess = () => resolve(req.result ? new Uint8Array(req.result as ArrayBuffer) : undefined);
    req.onerror = () => reject(req.error);
  });
}

export async function putDisk(key: string, image: Uint8Array): Promise<void> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(image.slice().buffer, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
