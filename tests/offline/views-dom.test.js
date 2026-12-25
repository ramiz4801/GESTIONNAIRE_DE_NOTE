import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { render, esc } from '../../apps/offline/js/views.js';

/** DOM minimal : chaque élément requis par le rendu des résultats est un objet
 * avec les propriétés texte/HTML manipulées par les vues. */
function installFakeDom() {
  const elements = new Map();
  globalThis.document = {
    getElementById(id) {
      if (!elements.has(id)) {
        elements.set(id, {
          id,
          innerHTML: '',
          textContent: '',
          value: '',
          disabled: false,
          max: '',
          placeholder: '',
          options: [],
          querySelector() { return { disabled: false }; },
        });
      }
      return elements.get(id);
    },
  };
  return elements;
}

function sampleState(overrides = {}) {
  return {
    activeYear: '2026-2027',
    classFilter: 'all',
    defaultScale: 20,
    classes: [
      { id: 1, name: 'CP1', order: 1 },
      { id: 7, name: 'Non affecté', order: 99 },
    ],
    students: [
      {
        id: 1, name: 'Alice', class_id: 1, school_year: '2026-2027', sex: 'F', birthdate: '2018-03-12',
      },
    ],
    subjects: [
      { id: 10, name: 'Français', class_id: 1, scale: 10, coefficient: 1, counts: true, rounding: 0 },
    ],
    grades: [{ id: 100, student_id: 1, subject_id: 10, value: 7 }],
    settings: { schoolYears: ['2026-2027'], activeSchoolYear: '2026-2027' },
    ...overrides,
  };
}

test('views: échappe les noms d’élèves et de classes dans le tableau des résultats', () => {
  const elements = installFakeDom();
  const state = sampleState({
    students: [{
      id: 1,
      name: '<img src=x onerror=alert(1)>',
      class_id: 1,
      school_year: '2026-2027',
    }],
    classes: [{ id: 1, name: '<b>CP1</b>', order: 1 }],
    subjects: [{
      id: 10, name: '<script>alert(1)</script>', class_id: 1, scale: 10, coefficient: 1, counts: true, rounding: 0,
    }],
  });
  render(state, 'results', 1);
  const body = elements.get('tbody').innerHTML;
  assert.ok(body.includes('&lt;img src=x onerror=alert(1)&gt;'));
  assert.ok(!body.includes('<img src=x'));
  assert.ok(body.includes('&lt;b&gt;CP1&lt;/b&gt;'));
  assert.ok(!body.includes('<b>CP1</b>'));
  const header = elements.get('theadRow').innerHTML;
  assert.ok(header.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(!header.includes('<script>'));
  assert.equal(esc('"&\'<>'), '&quot;&amp;&#39;&lt;&gt;');
});

test('views: rend l’onglet données sans erreur avec les éléments attendus', () => {
  const elements = installFakeDom();
  const state = sampleState();
  render(state, 'data', 1);
  assert.match(elements.get('classesList').innerHTML, /CP1/);
  assert.match(elements.get('yearsList').innerHTML, /2026-2027/);
  assert.equal(elements.get('classesCount').textContent, '2');
  assert.equal(elements.get('exportBulletinsBtn').disabled, false);
});

test('views: l’édition d’un élève propose et conserve le lieu de naissance', () => {
  const elements = installFakeDom();
  const state = sampleState({
    students: [{
      id: 1, name: 'Alice', class_id: 1, school_year: '2026-2027', sex: 'F',
      birthdate: '2018-03-12', birthplace: 'Bamako',
    }],
  });
  render(state, 'students', 1);
  const list = elements.get('studentsList').innerHTML;
  assert.match(list, /name="birthplace"/);
  assert.match(list, /value="Bamako"/);
  assert.match(list, /Bamako/);
});

test('views: l’index fournit l’écran de reprise si le stockage local échoue', () => {
  const html = readFileSync(
    new URL('../../apps/offline/index.html', import.meta.url),
    'utf-8',
  );
  assert.match(html, /id="bootError"/);
  assert.match(html, /id="bootErrorMessage"/);
  assert.match(html, /id="bootRetryBtn"/);
  const app = readFileSync(new URL('../../apps/offline/js/app.js', import.meta.url), 'utf-8');
  assert.match(app, /function showBootError/);
  assert.match(app, /async function startApp/);
  // Les erreurs d'écouteurs async globaux ne doivent plus être silencieuses.
  assert.match(app, /Opération impossible/);
  assert.match(app, /Impossible d’ouvrir l’année/);
  assert.match(app, /Impossible de réinitialiser les données/);
});
