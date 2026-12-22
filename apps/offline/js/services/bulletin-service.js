/* Service d'export des bulletins scolaires au format PDF. */

import { buildBulletinsPdf, bulletinFilename } from '../bulletins.js';
import { downloadBlob } from '../exporters.js';

export async function exportBulletinsPdf(state, options = {}) {
  const blob = buildBulletinsPdf(state, options);
  const filename = bulletinFilename(state, options);
  await downloadBlob(filename, blob, 'application/pdf');
  return filename;
}
