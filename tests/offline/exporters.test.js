import test from 'node:test';
import assert from 'node:assert/strict';
import { buildResultsWorkbook } from '../../apps/offline/js/exporters.js';
import { compute } from '../../apps/offline/js/domain/grades.js';

function exportState() {
  return {
    activeYear: '2026-2027',
    classFilter: 'all',
    scopeLabel: 'Toute l’école',
    classes: [{ id: 1, name: 'CP1', order: 1 }],
    subjects: [
      { id: 10, class_id: 1, name: 'Français', scale: 10, coefficient: 1, counts: true, rounding: 0 },
      { id: 11, class_id: 1, name: 'Mathématiques', scale: 20, coefficient: 2, counts: true, rounding: 0 },
    ],
    students: [
      { id: 1, name: 'Alice', class_id: 1, school_year: '2026-2027', sex: 'F', birthdate: '2018-03-12', birthplace: 'Bamako', notes: '' },
      { id: 2, name: 'Brahim', class_id: 1, school_year: '2026-2027', sex: 'M', birthdate: '2017-11-04', birthplace: 'Kayes', notes: 'Suivi' },
    ],
    grades: [
      { id: 1, student_id: 1, subject_id: 10, value: 8 },
      { id: 2, student_id: 1, subject_id: 11, value: 15 },
      { id: 3, student_id: 2, subject_id: 10, value: 5 },
      { id: 4, student_id: 2, subject_id: 11, value: 10 },
    ],
  };
}

test('buildResultsWorkbook élargit la colonne Noms & Prénoms pour un nom long', async () => {
  const state = exportState();
  const longName = 'Kouassi-Bamba Adjoua Marie-Antoinette Sylvie';
  state.students[0].name = longName;
  const blob = buildResultsWorkbook(state, compute(state, state.students));
  const text = Buffer.from(await blob.arrayBuffer()).toString('utf8');
  const widths = [...text.matchAll(/<col min="2" max="2" width="([0-9.]+)"/g)]
    .map((match) => Number(match[1]));
  assert.equal(widths.length, 3, 'les colonnes des trois feuilles doivent être trouvées');
  const wide = widths.filter((width) => width >= longName.length + 4);
  assert.equal(wide.length, 2, 'les feuilles Notes et Résultats doivent élargir la colonne des noms');
});

test('buildResultsWorkbook ajoute le lieu de naissance dans Notes et Résultats', async () => {
  const state = exportState();
  state.students[0].birthplace = 'Bamako';
  state.students[1].birthplace = 'Kayes';
  const blob = buildResultsWorkbook(state, compute(state, state.students));
  const text = Buffer.from(await blob.arrayBuffer()).toString('utf8');
  assert.equal((text.match(/Lieu de/g) || []).length, 2, 'en-tête présent dans les deux feuilles');
  assert.equal((text.match(/>Bamako</g) || []).length, 2, 'lieu de naissance présent dans les deux feuilles');
  assert.equal((text.match(/>Kayes</g) || []).length, 2, 'second lieu de naissance présent dans les deux feuilles');
});

test('buildResultsWorkbook produit un classeur XLSX avec les 3 feuilles et les données', async () => {
  const state = exportState();
  const blob = buildResultsWorkbook(state, compute(state, state.students));
  assert.ok(blob instanceof Blob);
  assert.ok(blob.size > 2000);
  const buffer = Buffer.from(await blob.arrayBuffer());
  const text = buffer.toString('utf8');
  assert.ok(text.startsWith('PK'));
  for (const marker of ['Notes', 'Résultats', 'Configuration', 'Alice', 'Brahim', 'Mathématiques']) {
    assert.ok(text.includes(marker), `marqueur absent : ${marker}`);
  }
  // Les styles incluent une police rouge pour les élèves de sexe féminin.
  assert.ok(text.includes('FF0000'));
  assert.ok(text.includes('Moyenne /10'));
});
