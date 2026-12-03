const DB_NAME = 'strike-chapter-vault-v1';
const STORE_NAME = 'files';
const DB_VERSION = 1;

// Graceful in-memory fallback when IndexedDB is unavailable (e.g., jsdom tests or private browsing)
const memoryBlobFallback = new Map<string, Blob>();

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined' && typeof indexedDB.open === 'function';
}

function openVaultDb(): Promise<IDBDatabase | null> {
  if (!hasIndexedDb()) return Promise.resolve(null);

  return new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveVaultBlobLocal(resourceId: string, blob: Blob): Promise<void> {
  const db = await openVaultDb();
  if (!db) {
    memoryBlobFallback.set(resourceId, blob);
    return;
  }

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(blob, resourceId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => {
        memoryBlobFallback.set(resourceId, blob);
        resolve();
      };
    } catch {
      memoryBlobFallback.set(resourceId, blob);
      resolve();
    }
  });
}

export async function loadVaultBlobLocal(resourceId: string): Promise<Blob | null> {
  const db = await openVaultDb();
  if (!db) {
    return memoryBlobFallback.get(resourceId) ?? null;
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(resourceId);
      req.onsuccess = () => {
        const val = req.result;
        if (val instanceof Blob) {
          resolve(val);
        } else {
          resolve(memoryBlobFallback.get(resourceId) ?? null);
        }
      };
      req.onerror = () => resolve(memoryBlobFallback.get(resourceId) ?? null);
    } catch {
      resolve(memoryBlobFallback.get(resourceId) ?? null);
    }
  });
}

export async function deleteVaultBlobLocal(resourceId: string): Promise<void> {
  memoryBlobFallback.delete(resourceId);
  const db = await openVaultDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(resourceId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function listVaultBlobIdsLocal(): Promise<string[]> {
  const db = await openVaultDb();
  if (!db) {
    return Array.from(memoryBlobFallback.keys());
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const ids = new Set<string>(memoryBlobFallback.keys());
      const cursorReq = store.openKeyCursor();
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (cursor) {
          if (typeof cursor.key === 'string') {
            ids.add(cursor.key);
          }
          cursor.continue();
        } else {
          resolve(Array.from(ids));
        }
      };
      cursorReq.onerror = () => resolve(Array.from(ids));
    } catch {
      resolve(Array.from(memoryBlobFallback.keys()));
    }
  });
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not convert file blob to data URL.'));
      }
    };
    reader.onerror = () => reject(new Error('Failed to read file blob.'));
    reader.readAsDataURL(blob);
  });
}

export function dataUrlToBlob(dataUrl: string): Blob {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) {
    return new Blob([], { type: 'application/octet-stream' });
  }
  const header = dataUrl.slice(0, commaIdx);
  const base64 = dataUrl.slice(commaIdx + 1);
  const mimeMatch = header.match(/^data:([^;]+)/);
  const mimeType = mimeMatch ? mimeMatch[1] : 'application/octet-stream';

  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}
