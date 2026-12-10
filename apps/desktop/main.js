'use strict';

const { app, BrowserWindow, Menu, protocol, session, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const SCHEME = 'gdn';
const HOST = 'app';
const APP_NAME = 'Gestionnaire de Notes';
const SMOKE_TEST = process.argv.includes('--smoke-test');

// En développement, on sert directement apps/offline.
// Dans l'application empaquetée, les fichiers sont copiés dans ./web.
const DEV_ROOT = path.join(__dirname, '..', 'offline');
const WEB_ROOT = fs.existsSync(path.join(__dirname, 'web'))
  ? path.join(__dirname, 'web')
  : DEV_ROOT;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

protocol.registerSchemesAsPrivileged([
  {
    scheme: SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
      allowServiceWorkers: true,
    },
  },
]);

function resolveAsset(requestUrl) {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(requestUrl).pathname);
  } catch (_) {
    return null;
  }
  if (!pathname || pathname === '/') pathname = '/index.html';
  const target = path.normalize(path.join(WEB_ROOT, pathname));
  if (target !== WEB_ROOT && !target.startsWith(WEB_ROOT + path.sep)) return null;
  try {
    if (!fs.statSync(target).isFile()) return null;
  } catch (_) {
    return null;
  }
  return target;
}

function registerProtocol() {
  protocol.handle(SCHEME, async (request) => {
    const file = resolveAsset(request.url);
    if (!file) return new Response('Fichier introuvable', { status: 404 });
    try {
      const body = await fs.promises.readFile(file);
      const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
      return new Response(body, {
        status: 200,
        headers: {
          'content-type': type,
          'cache-control': 'no-cache',
        },
      });
    } catch (error) {
      return new Response(`Erreur de lecture : ${error.message}`, { status: 500 });
    }
  });
}

function uniqueDownloadPath(filename) {
  const directory = app.getPath('downloads');
  const safeName = path.basename(filename || 'export.xlsx').replace(/[<>:"/\\|?*]/g, '-');
  const extension = path.extname(safeName);
  const base = path.basename(safeName, extension);
  let candidate = path.join(directory, safeName);
  let index = 1;
  while (fs.existsSync(candidate)) {
    candidate = path.join(directory, `${base} (${index})${extension}`);
    index += 1;
  }
  return candidate;
}

function buildMenu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    {
      label: 'Édition',
      submenu: [
        { role: 'undo', label: 'Annuler' },
        { role: 'redo', label: 'Rétablir' },
        { type: 'separator' },
        { role: 'cut', label: 'Couper' },
        { role: 'copy', label: 'Copier' },
        { role: 'paste', label: 'Coller' },
        { role: 'selectAll', label: 'Tout sélectionner' },
      ],
    },
    {
      label: 'Affichage',
      submenu: [
        { role: 'reload', label: 'Recharger' },
        { role: 'resetZoom', label: 'Taille réelle' },
        { role: 'zoomIn', label: 'Agrandir' },
        { role: 'zoomOut', label: 'Réduire' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: 'Plein écran' },
      ],
    },
    {
      label: 'Fenêtre',
      submenu: [
        { role: 'minimize', label: 'Réduire' },
        { role: 'close', label: 'Fermer' },
      ],
    },
  ]));
}

function createWindow() {
  const window = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 960,
    minHeight: 620,
    show: false,
    backgroundColor: '#0f766e',
    title: APP_NAME,
    icon: path.join(__dirname, 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
    },
  });

  window.once('ready-to-show', () => {
    if (!SMOKE_TEST) window.show();
  });
  window.loadURL(`${SCHEME}://${HOST}/index.html`);

  if (SMOKE_TEST) {
    window.webContents.once('did-finish-load', async () => {
      try {
        const result = await window.webContents.executeJavaScript(`(async () => {
          const deadline = Date.now() + 15000;
          while (Date.now() < deadline && !document.querySelector('.class-chip')) {
            await new Promise((resolve) => setTimeout(resolve, 100));
          }
          const opened = await new Promise((resolve, reject) => {
            const request = indexedDB.open('gdn-desktop-smoke', 1);
            request.onupgradeneeded = () => request.result.createObjectStore('test');
            request.onsuccess = () => { request.result.close(); resolve(true); };
            request.onerror = () => reject(request.error);
          });
          return {
            title: document.title,
            chips: document.querySelectorAll('.class-chip').length,
            desktop: window.GDN_DESKTOP === true,
            indexedDB: opened,
            students: document.getElementById('studentsCount')?.textContent || '',
          };
        })()`);
        const ok = result.desktop && result.indexedDB && result.chips >= 7;
        console.log(`SMOKE_${ok ? 'OK' : 'FAIL'} ${JSON.stringify(result)}`);
        app.exit(ok ? 0 : 1);
      } catch (error) {
        console.error('SMOKE_FAIL', error);
        app.exit(1);
      }
    });
  }

  window.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  window.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(`${SCHEME}://${HOST}/`)) event.preventDefault();
  });

  return window;
}

app.setName(APP_NAME);
app.setPath('userData', path.join(app.getPath('appData'), APP_NAME));
app.setAppUserModelId('com.gdn.notes.desktop');

const hasLock = app.requestSingleInstanceLock();
if (!hasLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const [window] = BrowserWindow.getAllWindows();
    if (!window) return;
    if (window.isMinimized()) window.restore();
    window.focus();
  });

  app.whenReady().then(() => {
    registerProtocol();
    buildMenu();

    session.defaultSession.on('will-download', (event, item) => {
      item.setSavePath(uniqueDownloadPath(item.getFilename()));
    });

    createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
