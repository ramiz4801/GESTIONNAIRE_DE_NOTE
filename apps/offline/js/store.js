/* État applicatif et abonnements. Les vues ne lisent jamais IndexedDB
 * directement : elles reçoivent l'état courant via le store. */

import {
  openDB,
  getAllData,
  ensureSchoolSettings,
  ensureSubjectDefaults,
  currentSchoolYear,
} from './db.js';
import { createSyncBus } from './sync.js';

const SCALE_KEY = 'gdn-scale';
const DEFAULT_SCALE_KEY = 'gdn-default-scale';
const CLASS_FILTER_KEY = 'gdn-class-filter';

function getStoredDefaultScale() {
  try {
    const raw = localStorage.getItem(DEFAULT_SCALE_KEY) ?? localStorage.getItem(SCALE_KEY);
    const value = Number(raw);
    return value === 10 ? 10 : 20;
  } catch (_) {
    return 20;
  }
}

function getStoredClassFilter() {
  try {
    return localStorage.getItem(CLASS_FILTER_KEY) || 'all';
  } catch (_) {
    return 'all';
  }
}

function storeClassFilter(value) {
  try {
    localStorage.setItem(CLASS_FILTER_KEY, value);
  } catch (_) {
    // Stockage local indisponible : le filtre reste valable pour la session.
  }
}

function initialState() {
  return {
    students: [],
    subjects: [],
    grades: [],
    classes: [],
    settings: {},
    defaultScale: getStoredDefaultScale(),
    activeYear: currentSchoolYear(),
    classFilter: getStoredClassFilter(),
  };
}

export function createStore(options = {}) {
  let db = null;
  let state = initialState();
  const listeners = new Set();
  let syncBus = null;
  let unsubscribeSync = null;
  let loadChain = Promise.resolve();
  let closed = false;

  async function loadState() {
    const schoolSettings = await ensureSchoolSettings(db);
    const data = await getAllData(db);
    let classFilter = getStoredClassFilter();
    if (classFilter !== 'all'
      && !data.classes.some((klass) => String(klass.id) === String(classFilter))) {
      classFilter = 'all';
      storeClassFilter('all');
    }
    state = {
      ...state,
      ...data,
      settings: { ...data.settings, ...schoolSettings },
      activeYear: schoolSettings.activeSchoolYear,
      classFilter,
    };
    store.notify();
    return state;
  }

  function enqueueLoad() {
    const next = loadChain.then(loadState, loadState);
    loadChain = next.catch(() => {});
    return next;
  }

  function setupSync() {
    if (syncBus || options.sync === false) return;
    syncBus = createSyncBus();
    unsubscribeSync = syncBus.subscribe(() => {
      if (closed) return;
      // Rechargement silencieux : on ne rediffuse pas l'événement reçu.
      enqueueLoad().catch(() => {});
    });
  }

  const store = {
    get db() {
      return db;
    },
    get state() {
      return state;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    notify() {
      for (const listener of listeners) listener(state);
    },
    patch(partial) {
      state = { ...state, ...partial };
      if (partial.classFilter !== undefined) storeClassFilter(partial.classFilter);
      store.notify();
    },
    async init() {
      db = await openDB();
      await ensureSubjectDefaults(db);
      if (!closed) setupSync();
      await enqueueLoad();
      return store;
    },
    async refresh() {
      const result = await enqueueLoad();
      syncBus?.emit();
      return result;
    },
    /** Recharge l'état suite à une modification venue d'un autre onglet. */
    reload() {
      return enqueueLoad();
    },
    destroy() {
      closed = true;
      unsubscribeSync?.();
      unsubscribeSync = null;
      syncBus?.close();
      syncBus = null;
      listeners.clear();
    },
  };

  return store;
}
