// Keeps the bulk-upload draft's image files in IndexedDB. localStorage can't hold
// File objects, so the text fields stay there and the files live here, keyed by the
// same draft key (which includes the trust id). Every call fails soft: if IndexedDB
// is unavailable the draft simply comes back without images.

const DB_NAME = "bulkProductUploadFiles";
const STORE = "drafts";

function openDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function run(mode, action) {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const request = action(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(request?.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

// filesByTempId: { [tempId]: File[] } in display order (primary first).
export async function saveDraftFiles(key, filesByTempId) {
  try {
    await run("readwrite", (store) => store.put(filesByTempId, key));
    return true;
  } catch {
    return false;
  }
}

export async function loadDraftFiles(key) {
  try {
    return (await run("readonly", (store) => store.get(key))) || {};
  } catch {
    return {};
  }
}

export async function clearDraftFiles(key) {
  try {
    await run("readwrite", (store) => store.delete(key));
  } catch {
    // nothing to clear
  }
}
