/* Adaptateur de plateforme : navigateur/PWA, Capacitor Android, Electron. */

export function isNativeCapacitor() {
  return typeof window !== 'undefined' && Boolean(
    window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function'
      && window.Capacitor.isNativePlatform(),
  );
}

export function isDesktop() {
  return typeof window !== 'undefined' && Boolean(window.GDN_DESKTOP);
}

export function isEmbeddedApp() {
  return isNativeCapacitor() || isDesktop();
}

export function updateNetworkStatus(el) {
  if (!el) return;
  if (isDesktop() || isNativeCapacitor()) {
    el.textContent = 'Données locales';
    el.className = 'pill online';
    return;
  }
  const online = navigator.onLine;
  el.textContent = online ? 'En ligne' : 'Hors ligne';
  el.className = `pill${online ? ' online' : ''}`;
}

export async function registerServiceWorker() {
  if (!('serviceWorker' in navigator) || isEmbeddedApp()) return;
  try {
    await navigator.serviceWorker.register('./sw.js');
  } catch (error) {
    console.warn('Service Worker indisponible', error);
  }
}

export function bindInstallPrompt(button) {
  if (!button) return;
  let deferredPrompt = null;
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredPrompt = event;
    button.hidden = false;
  });
  button.addEventListener('click', async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    await deferredPrompt.userChoice;
    deferredPrompt = null;
    button.hidden = true;
  });
}

export async function loadVersion() {
  try {
    const response = await fetch('./version.json', { cache: 'no-store' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.json();
  } catch (_) {
    return { versionName: '—', versionCode: null };
  }
}
