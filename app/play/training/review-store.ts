import { observeRecall, validRecord, type RecallRecord } from './review';

let connection: Promise<IDBDatabase> | undefined;

function openReviewStore(): Promise<IDBDatabase> {
  if (!connection) {
    connection = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('bhashayantra-arena-recall-v1', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('items', { keyPath: 'id' });
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => { db.close(); connection = undefined; };
        resolve(db);
      };
    }).catch(error => { connection = undefined; throw error; });
  }
  return connection;
}

export async function readReview(): Promise<RecallRecord[]> {
  const db = await openReviewStore();
  return new Promise((resolve, reject) => {
    const request = db.transaction('items').objectStore('items').getAll();
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result.filter(validRecord));
  });
}

export async function saveRecall(id: string, correct: boolean, now: number): Promise<RecallRecord> {
  const db = await openReviewStore();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('items', 'readwrite');
    const store = tx.objectStore('items');
    const read = store.get(id);
    let next: RecallRecord;
    read.onsuccess = () => {
      next = observeRecall(id, validRecord(read.result) ? read.result : undefined, correct, now);
      store.put(next);
    };
    tx.oncomplete = () => resolve(next);
    tx.onabort = () => reject(tx.error ?? new Error('Practice storage unavailable'));
  });
}
