/* Sous-ensemble en mémoire d'IndexedDB pour les tests Node.
 *
 * Couvre uniquement les opérations utilisées par apps/offline/js/db.js :
 * open/upgrade, transactions multi-magasins avec rollback, get/getAll/add/put/
 * delete/clear/count, index simples et cursors. Il ne remplace pas un vrai
 * navigateur mais permet de tester les invariants et l'atomicité. */

const databases = new Map();

function clone(value) {
  return value === undefined ? undefined : structuredClone(value);
}

function compareKeys(a, b) {
  if (Array.isArray(a) && Array.isArray(b)) {
    const length = Math.min(a.length, b.length);
    for (let index = 0; index < length; index += 1) {
      const diff = compareKeys(a[index], b[index]);
      if (diff !== 0) return diff;
    }
    return a.length - b.length;
  }
  if (Array.isArray(a)) return 1;
  if (Array.isArray(b)) return -1;
  if (a === b) return 0;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  const left = String(a);
  const right = String(b);
  return left < right ? -1 : left > right ? 1 : 0;
}

function keyPathValue(value, keyPath) {
  if (Array.isArray(keyPath)) {
    const parts = keyPath.map((part) => value?.[part]);
    return parts.every((part) => part !== undefined && part !== null) ? parts : undefined;
  }
  const result = value?.[keyPath];
  return result === undefined || result === null ? undefined : result;
}

function keyInRange(key, range) {
  if (!range) return true;
  if (range.only !== undefined) return compareKeys(key, range.only) === 0;
  if (range.lower !== undefined) {
    const diff = compareKeys(key, range.lower);
    if (diff < 0 || (range.lowerOpen && diff === 0)) return false;
  }
  if (range.upper !== undefined) {
    const diff = compareKeys(key, range.upper);
    if (diff > 0 || (range.upperOpen && diff === 0)) return false;
  }
  return true;
}

function makeRequest(tx, executor) {
  const request = {
    result: undefined,
    error: null,
    readyState: 'pending',
    onsuccess: null,
    onerror: null,
  };
  const settle = () => {
    if (tx._finished || tx._aborted) {
      request.error = new Error('Transaction annulée.');
      request.readyState = 'done';
      if (typeof request.onerror === 'function') request.onerror({ target: request });
      tx._finishRequest();
      return;
    }
    request.readyState = 'done';
    try {
      request.result = executor();
    } catch (error) {
      request.error = error;
      if (typeof request.onerror === 'function') request.onerror({ target: request });
      tx._finishRequest();
      return;
    }
    if (typeof request.onsuccess === 'function') request.onsuccess({ target: request });
    tx._finishRequest();
  };
  if (tx._finished || tx._aborted) {
    queueMicrotask(() => {
      request.error = new Error('Transaction terminée.');
      if (typeof request.onerror === 'function') request.onerror({ target: request });
    });
    return request;
  }
  tx._pending += 1;
  queueMicrotask(settle);
  return request;
}

function makeCursorRequest(tx, entries, onPosition) {
  const request = {
    result: null,
    error: null,
    readyState: 'pending',
    onsuccess: null,
    onerror: null,
  };
  let index = 0;
  let advanced = false;

  function sendCurrent() {
    if (tx._finished || tx._aborted) return;
    if (index >= entries.length) {
      request.result = null;
      request.readyState = 'done';
      if (typeof request.onsuccess === 'function') request.onsuccess({ target: request });
      tx._finishRequest();
      return;
    }
    const entry = entries[index];
    const cursor = {
      key: entry.primaryKey,
      primaryKey: entry.primaryKey,
      value: clone(entry.value),
      continue() {
        if (advanced) return;
        advanced = true;
        index += 1;
        queueMicrotask(() => {
          advanced = false;
          sendCurrent();
        });
      },
      update(value) {
        const next = clone(value);
        const keyPath = entry.store.keyPath;
        if (keyPath && !Array.isArray(keyPath)) next[keyPath] = entry.primaryKey;
        entry.store.records.set(entry.primaryKey, next);
        return { result: entry.primaryKey };
      },
      delete() {
        entry.store.records.delete(entry.primaryKey);
        return { result: undefined };
      },
    };
    request.result = cursor;
    if (typeof onPosition === 'function') onPosition(entry);
    if (typeof request.onsuccess === 'function') request.onsuccess({ target: request });
  }

  tx._pending += 1;
  queueMicrotask(sendCurrent);
  return request;
}

class FakeStore {
  constructor(name, options = {}) {
    this.name = name;
    this.keyPath = options.keyPath ?? null;
    this.autoIncrement = Boolean(options.autoIncrement);
    this.records = new Map();
    this.nextKey = 1;
    this.indexes = new Map();
  }

  get indexNames() {
    return { contains: (name) => this.indexes.has(name) };
  }

  createIndex(name, keyPath, options = {}) {
    if (this.indexes.has(name)) throw new Error(`Index déjà présent : ${name}`);
    this.indexes.set(name, { name, keyPath, unique: Boolean(options.unique) });
    return this.indexes.get(name);
  }

  resolveKey(value) {
    if (!this.keyPath) return undefined;
    return keyPathValue(value, this.keyPath);
  }

  sortedRecords() {
    return [...this.records.entries()]
      .map(([key, value]) => ({ primaryKey: key, value }))
      .sort((a, b) => compareKeys(a.primaryKey, b.primaryKey));
  }

  matchingIndex(indexName, range) {
    const index = this.indexes.get(indexName);
    if (!index) throw new Error(`Index introuvable : ${indexName}`);
    return this.sortedRecords()
      .map((entry) => ({ ...entry, indexKey: keyPathValue(entry.value, index.keyPath) }))
      .filter((entry) => entry.indexKey !== undefined && keyInRange(entry.indexKey, range))
      .sort((a, b) => compareKeys(a.indexKey, b.indexKey) || compareKeys(a.primaryKey, b.primaryKey));
  }
}

function addRecord(store, value, overwrite) {
  if (value === null || typeof value !== 'object') throw new TypeError('Enregistrement invalide.');
  const record = clone(value);
  let key = store.resolveKey(record);
  if (key === undefined) {
    if (!store.autoIncrement) throw new Error('Clé requise.');
    key = store.nextKey;
    if (store.keyPath) record[store.keyPath] = key;
  }
  if (store.autoIncrement && typeof key === 'number' && key >= store.nextKey) {
    store.nextKey = key + 1;
  }
  if (!overwrite && store.records.has(key)) throw new Error('Contrainte : clé déjà présente.');
  for (const index of store.indexes.values()) {
    if (!index.unique) continue;
    const indexKey = keyPathValue(record, index.keyPath);
    if (indexKey === undefined) continue;
    for (const [existingKey, existing] of store.records.entries()) {
      if (existingKey === key) continue;
      const other = keyPathValue(existing, index.keyPath);
      if (other !== undefined && compareKeys(other, indexKey) === 0) {
        throw new Error('Contrainte : index unique violé.');
      }
    }
  }
  store.records.set(key, record);
  return key;
}

class FakeTransaction {
  constructor(db, storeNames, mode = 'readonly', upgrade = false) {
    this.db = db;
    this.mode = mode;
    this.upgrade = upgrade;
    this._storeNames = upgrade ? [] : [...storeNames];
    if (!upgrade) {
      for (const name of this._storeNames) {
        if (!db._stores.has(name)) throw new Error(`Magasin introuvable : ${name}`);
      }
    }
    this._pending = 0;
    this._finished = false;
    this._aborted = false;
    this._checkScheduled = false;
    this._onIdle = null;
    this.error = null;
    this.oncomplete = null;
    this.onerror = null;
    this.onabort = null;
    this._handles = new Map();
    this._snapshot = new Map();
    if (mode === 'readwrite' || upgrade) {
      for (const name of this._storeNames) {
        const store = db._stores.get(name);
        this._snapshot.set(name, {
          records: new Map([...store.records.entries()].map(([key, value]) => [key, clone(value)])),
          nextKey: store.nextKey,
        });
      }
    }
  }

  _checkComplete() {
    if (this._finished || this._aborted || this._pending !== 0 || this._checkScheduled) return;
    this._checkScheduled = true;
    // Une transaction IndexedDB réelle ne se termine qu'après la fin de la
    // boucle de microtâches : les continutations de promesses peuvent encore
    // émettre des requêtes. On diffère donc la vérification à une macrotâche.
    setTimeout(() => {
      this._checkScheduled = false;
      if (this._finished || this._aborted || this._pending !== 0) return;
      if (typeof this._onIdle === 'function') {
        const callback = this._onIdle;
        this._onIdle = null;
        this._finished = true;
        callback();
        return;
      }
      this._finished = true;
      if (typeof this.oncomplete === 'function') this.oncomplete({ target: this });
    }, 0);
  }

  _finishRequest() {
    this._pending = Math.max(0, this._pending - 1);
    this._checkComplete();
  }

  abort() {
    if (this._finished || this._aborted) return;
    this._aborted = true;
    this._finished = true;
    this.error = new Error('Transaction annulée.');
    for (const [name, snapshot] of this._snapshot.entries()) {
      const store = this.db._stores.get(name);
      if (!store) continue;
      store.records = snapshot.records;
      store.nextKey = snapshot.nextKey;
    }
    queueMicrotask(() => {
      if (typeof this.onabort === 'function') this.onabort({ target: this });
    });
  }

  _writeAllowed() {
    if (this._finished) throw new Error('Transaction terminée.');
    if (this.mode === 'readonly') throw new Error('Transaction en lecture seule.');
  }

  _storeHandle(name) {
    if (!this.upgrade && !this._storeNames.includes(name)) {
      throw new Error(`Magasin hors transaction : ${name}`);
    }
    if (this._handles.has(name)) return this._handles.get(name);
    const tx = this;
    const handle = {
      get indexNames() {
        return tx.db._stores.get(name).indexNames;
      },
      createIndex(indexName, keyPath, options) {
        return tx.db._stores.get(name).createIndex(indexName, keyPath, options);
      },
      get(key) {
        return makeRequest(tx, () => {
          const value = tx.db._stores.get(name).records.get(key);
          return value === undefined ? undefined : clone(value);
        });
      },
      getAll() {
        return makeRequest(tx, () => tx.db._stores.get(name).sortedRecords()
          .map((entry) => clone(entry.value)));
      },
      count() {
        return makeRequest(tx, () => tx.db._stores.get(name).records.size);
      },
      add(value) {
        tx._writeAllowed();
        return makeRequest(tx, () => addRecord(tx.db._stores.get(name), value, false));
      },
      put(value) {
        tx._writeAllowed();
        return makeRequest(tx, () => addRecord(tx.db._stores.get(name), value, true));
      },
      delete(key) {
        tx._writeAllowed();
        return makeRequest(tx, () => {
          tx.db._stores.get(name).records.delete(key);
          return undefined;
        });
      },
      clear() {
        tx._writeAllowed();
        return makeRequest(tx, () => {
          tx.db._stores.get(name).records.clear();
          return undefined;
        });
      },
      openCursor(range) {
        const store = tx.db._stores.get(name);
        return makeCursorRequest(
          tx,
          store.sortedRecords()
            .filter((entry) => keyInRange(entry.primaryKey, range))
            .map((entry) => ({ ...entry, store })),
          null,
        );
      },
      index(indexName) {
        return {
          getAll(indexRange) {
            return makeRequest(tx, () => tx.db._stores.get(name).matchingIndex(indexName, indexRange)
              .map((entry) => clone(entry.value)));
          },
          count(indexRange) {
            return makeRequest(tx, () => tx.db._stores.get(name)
              .matchingIndex(indexName, indexRange).length);
          },
          openCursor(indexRange) {
            const store = tx.db._stores.get(name);
            return makeCursorRequest(
              tx,
              store.matchingIndex(indexName, indexRange)
                .map((entry) => ({ ...entry, store })),
              null,
            );
          },
        };
      },
    };
    this._handles.set(name, handle);
    return handle;
  }

  objectStore(name) {
    return this._storeHandle(name);
  }
}

class FakeDatabase {
  constructor(name) {
    this.name = name;
    this.version = 0;
    this._stores = new Map();
    this._activeUpgradeTx = null;
  }

  get objectStoreNames() {
    return { contains: (name) => this._stores.has(name) };
  }

  createObjectStore(name, options = {}) {
    if (!this._activeUpgradeTx) throw new Error('createObjectStore hors mise à niveau.');
    if (this._stores.has(name)) throw new Error(`Magasin déjà présent : ${name}`);
    this._stores.set(name, new FakeStore(name, options));
    return this._activeUpgradeTx._storeHandle(name);
  }

  transaction(names, mode = 'readonly') {
    const list = Array.isArray(names) ? names : [names];
    return new FakeTransaction(this, list, mode, false);
  }

  close() {}
}

function openDatabase(name, version) {
  const request = {
    result: null,
    transaction: null,
    error: null,
    onupgradeneeded: null,
    onsuccess: null,
    onerror: null,
  };
  let database = databases.get(name);
  const targetVersion = version == null ? (database?.version || 1) : version;
  if (database && targetVersion < database.version) {
    queueMicrotask(() => {
      request.error = new Error('VersionError');
      if (typeof request.onerror === 'function') request.onerror({ target: request });
    });
    return request;
  }
  if (!database) {
    database = new FakeDatabase(name);
    databases.set(name, database);
  }
  request.result = database;
  const oldVersion = database.version;
  const needsUpgrade = targetVersion > oldVersion;

  const finishOpen = () => {
    database.version = targetVersion;
    database._activeUpgradeTx = null;
    request.transaction = null;
    request.readyState = 'done';
    if (typeof request.onsuccess === 'function') request.onsuccess({ target: request });
  };

  if (needsUpgrade) {
    const upgradeTx = new FakeTransaction(database, [], 'versionchange', true);
    database._activeUpgradeTx = upgradeTx;
    request.transaction = upgradeTx;
    upgradeTx._onIdle = finishOpen;
    queueMicrotask(() => {
      try {
        if (typeof request.onupgradeneeded === 'function') {
          request.onupgradeneeded({ oldVersion, newVersion: targetVersion, target: request });
        }
      } catch (error) {
        request.error = error;
        if (typeof request.onerror === 'function') request.onerror({ target: request });
        return;
      }
      upgradeTx._checkComplete();
    });
  } else {
    queueMicrotask(finishOpen);
  }
  return request;
}

export function resetFakeIndexedDB() {
  databases.clear();
}

if (typeof globalThis.indexedDB === 'undefined') {
  globalThis.indexedDB = { open: openDatabase };
}
if (typeof globalThis.IDBKeyRange === 'undefined') {
  globalThis.IDBKeyRange = {
    only(value) {
      return { only: value };
    },
    lowerBound(value, open = false) {
      return { lower: value, lowerOpen: open };
    },
    upperBound(value, open = false) {
      return { upper: value, upperOpen: open };
    },
    bound(lower, upper, lowerOpen = false, upperOpen = false) {
      return { lower, upper, lowerOpen, upperOpen };
    },
  };
}

export const fakeIndexedDB = globalThis.indexedDB;
