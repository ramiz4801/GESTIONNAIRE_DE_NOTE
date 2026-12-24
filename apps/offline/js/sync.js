/* Synchronisation légère entre onglets/fenêtres du même navigateur.
 *
 * Un canal `BroadcastChannel` (repli sur l'événement `storage` quand il est
 * indisponible) signale qu'un autre onglet vient de modifier les données ;
 * chaque onglet recharge alors son état depuis IndexedDB. Aucune donnée
 * métier ne transite par le canal : seul un ping de changement est envoyé. */

export const SYNC_CHANNEL_NAME = 'gestionnaire-notes-sync';
const SYNC_STORAGE_KEY = 'gestionnaire-notes-sync-event';

function makeSourceId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

export function createSyncBus() {
  const source = makeSourceId();
  let channel = null;
  if (typeof BroadcastChannel === 'function') {
    try {
      channel = new BroadcastChannel(SYNC_CHANNEL_NAME);
      if (typeof channel.unref === 'function') channel.unref();
    } catch (_) {
      channel = null;
    }
  }

  function emit() {
    const message = { source, at: Date.now() };
    if (channel) {
      try {
        channel.postMessage(message);
      } catch (_) {
        // Canal fermé ou indisponible : le rafraîchissement local reste valide.
      }
      return;
    }
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem(SYNC_STORAGE_KEY, JSON.stringify(message));
      } catch (_) {
        // Stockage local indisponible : pas de synchronisation inter-onglets.
      }
    }
  }

  function subscribe(listener) {
    if (channel) {
      const onMessage = (event) => {
        const data = event?.data ?? event;
        if (!data || data.source === source) return;
        listener();
      };
      channel.addEventListener('message', onMessage);
      return () => {
        try { channel?.removeEventListener('message', onMessage); } catch (_) { /* ignoré */ }
      };
    }
    if (typeof window === 'undefined') return () => {};
    const onStorage = (event) => {
      if (event.key !== SYNC_STORAGE_KEY || !event.newValue) return;
      try {
        const data = JSON.parse(event.newValue);
        if (data && data.source !== source) listener();
      } catch (_) {
        // Message illisible : ignoré.
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }

  function close() {
    if (channel) {
      try { channel.close(); } catch (_) { /* ignoré */ }
      channel = null;
    }
  }

  return { source, emit, subscribe, close };
}
