/* Service de sauvegarde et restauration locale (fichier JSON). */

import { getAllData, replaceAllFromBackup } from '../db.js';
import { parseBackup, serializeBackup } from '../backup.js';
import { downloadBlob } from '../exporters.js';

function stamp() {
  return new Date().toISOString().slice(0, 10);
}

export async function exportBackupFile(db, meta = {}) {
  const data = await getAllData(db);
  const text = serializeBackup(data, meta);
  await downloadBlob(
    `sauvegarde-gestionnaire-notes-${stamp()}.json`,
    text,
    'application/json',
  );
}

export async function restoreBackupFile(db, file) {
  if (!file) throw new Error('Aucun fichier sélectionné.');
  const text = await file.text();
  const backup = parseBackup(text);
  await replaceAllFromBackup(db, backup);
  return backup;
}
