const databaseName = 'hslog-reader';
const storeName = 'saved-logs';
const savedLogKey = 'current';

/** Stores the selected log's bytes and browser file metadata. */
interface SavedLogRecord {
  key:          string;
  name:         string;
  type:         string;
  lastModified: number;
  content:      Blob;
}

/** Opens the local log database and creates its object store when needed. */
function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable'));
      return;
    }

    const request = indexedDB.open(databaseName, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(storeName, { keyPath: 'key' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Could not open local log storage'));
  });
}

/** Runs one object-store transaction and closes its database connection. */
function runTransaction<T>(
  database: IDBDatabase,
  mode: 'readonly' | 'readwrite',
  action: (store: IDBObjectStore) => IDBRequest<T>,
  failureMessage: string,
): Promise<T | undefined> {
  return new Promise((resolve, reject) => {
    let transaction: IDBTransaction;
    let request: IDBRequest<T>;

    try {
      transaction = database.transaction(storeName, mode);
      request = action(transaction.objectStore(storeName));
    } catch (error) {
      database.close();
      reject(error instanceof Error ? error : new Error(failureMessage));
      return;
    }

    transaction.oncomplete = () => {
      database.close();
      resolve(request.result);
    };
    /** Closes the database and rejects when the transaction fails or is aborted. */
    const fail = () => {
      database.close();
      reject(transaction.error ?? request.error ?? new Error(failureMessage));
    };
    transaction.onerror = fail;
    transaction.onabort = fail;
  });
}

/** Reads the selected log copy from this browser, if one exists. */
export async function readSavedLog(): Promise<File | null> {
  const database = await openDatabase();
  const record = await runTransaction(
    database,
    'readonly',
    store => store.get(savedLogKey) as IDBRequest<SavedLogRecord | undefined>,
    'Could not read the saved log',
  );

  if (!record) {
    return null;
  }

  try {
    return new File([record.content], record.name, {
      type:         record.type,
      lastModified: record.lastModified,
    });
  } catch (error) {
    throw error instanceof Error ? error : new Error('Could not restore the saved log');
  }
}

/** Replaces the single saved log without using its name as an identity. */
export async function writeSavedLog(file: File): Promise<void> {
  const database = await openDatabase();
  const content = file.slice(0, file.size, file.type);

  await runTransaction(
    database,
    'readwrite',
    store => store.put({
      key:          savedLogKey,
      name:         file.name,
      type:         file.type,
      lastModified: file.lastModified,
      content,
    } satisfies SavedLogRecord),
    'Could not save the selected log',
  );
}

/** Removes the single saved log copy from this browser. */
export async function deleteSavedLog(): Promise<void> {
  const database = await openDatabase();
  await runTransaction(
    database,
    'readwrite',
    store => store.delete(savedLogKey),
    'Could not clear the saved log',
  );
}
