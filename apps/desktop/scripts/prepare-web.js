'use strict';

// Copie la PWA hors ligne dans apps/desktop/web pour l'empaquetage.
// Le dossier produit n'est pas versionné.

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, '..', 'offline');
const DEST = path.join(ROOT, 'web');
const EXCLUDED = new Set(['dist', 'README.md', 'DIAGNOSTIC.md', 'sw.template.js']);

fs.rmSync(DEST, { recursive: true, force: true });
fs.cpSync(SRC, DEST, {
  recursive: true,
  filter(source) {
    const relative = path.relative(SRC, source);
    if (!relative) return true;
    const top = relative.split(path.sep)[0];
    if (EXCLUDED.has(top)) return false;
    if (top.startsWith('__')) return false;
    if (top.endsWith('.md')) return false;
    return true;
  },
});

const files = fs.readdirSync(DEST).sort();
if (!files.includes('index.html')) {
  throw new Error('index.html introuvable dans la copie de la PWA.');
}
console.log(`PWA copiée dans ${DEST} : ${files.join(', ')}`);
