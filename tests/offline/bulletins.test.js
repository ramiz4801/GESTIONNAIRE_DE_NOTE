import test from 'node:test';
import assert from 'node:assert/strict';
import {
  appreciationForAverage,
  buildBulletins,
  buildBulletinsPdf,
  buildBulletinsPdfBytes,
  bulletinFilename,
  formatFr,
} from '../../apps/offline/js/bulletins.js';

const NOW = new Date(2026, 11, 21, 10, 30);

function sampleState() {
  return {
    activeYear: '2026-2027',
    classFilter: 'all',
    classes: [
      { id: 1, name: 'CP1', order: 1 },
      { id: 2, name: 'CM2', order: 2 },
    ],
    subjects: [
      { id: 10, class_id: 1, name: 'Français', scale: 10, coefficient: 1, counts: true, rounding: 0 },
      { id: 11, class_id: 1, name: 'Mathématiques', scale: 20, coefficient: 2, counts: true, rounding: 0 },
      { id: 20, class_id: 2, name: 'Mathématiques', scale: 10, coefficient: 1, counts: true, rounding: 0.5 },
      { id: 21, class_id: 2, name: 'Lecture', scale: 20, coefficient: 2, counts: false, rounding: 0 },
    ],
    students: [
      {
        id: 1, name: 'Alice', class_id: 1, school_year: '2026-2027',
        sex: 'F', birthdate: '2018-03-12', notes: 'Élève sérieuse, à encourager à l’oral.',
      },
      { id: 2, name: 'Brahim', class_id: 1, school_year: '2026-2027', sex: 'M', birthdate: '2017-11-04', notes: '' },
      { id: 3, name: 'Chloé', class_id: 2, school_year: '2026-2027', sex: 'F', birthdate: '2015-06-21', notes: '' },
      { id: 4, name: 'Ancien', class_id: 2, school_year: '2025-2026', sex: 'M', birthdate: '', notes: '' },
    ],
    grades: [
      { id: 1, student_id: 1, subject_id: 10, value: 8 },
      { id: 2, student_id: 1, subject_id: 11, value: 15 },
      { id: 3, student_id: 2, subject_id: 10, value: 5 },
      { id: 4, student_id: 2, subject_id: 11, value: 10 },
      { id: 5, student_id: 3, subject_id: 20, value: 7.3 },
      { id: 6, student_id: 3, subject_id: 21, value: 18 },
      { id: 7, student_id: 4, subject_id: 20, value: 9 },
    ],
  };
}

test('appreciationForAverage et formatFr', () => {
  assert.equal(appreciationForAverage(9).label, 'Excellent');
  assert.equal(appreciationForAverage(7.67).label, 'Bien');
  assert.equal(appreciationForAverage(5).label, 'Passable');
  assert.equal(appreciationForAverage(4.2).label, 'Insuffisant');
  assert.equal(appreciationForAverage(null).label, 'Non évalué');
  assert.equal(formatFr(7.666), '7,67');
  assert.equal(formatFr(null), '—');
});

test('buildBulletins produit un bulletin complet par élève de l’année active', () => {
  const state = sampleState();
  const bulletins = buildBulletins(state);
  assert.deepEqual(bulletins.map((item) => item.studentName), ['Alice', 'Brahim', 'Chloé']);

  const alice = bulletins[0];
  assert.equal(alice.className, 'CP1');
  assert.equal(alice.classSize, 2);
  assert.equal(alice.average, 7.67);
  assert.equal(alice.rank, 1);
  assert.equal(alice.classAverage, (7.67 + 5) / 2);
  assert.equal(alice.appreciation.label, 'Bien');
  assert.equal(alice.observation, 'Élève sérieuse, à encourager à l’oral.');
  assert.equal(alice.birthdate, '12/03/2018');
  assert.equal(alice.sex, 'Fille');
  assert.deepEqual(alice.subjects.map((subject) => [subject.name, subject.average, subject.averageOn10]), [
    ['Français', 8, 8],
    ['Mathématiques', 15, 7.5],
  ]);

  const chloe = bulletins[2];
  assert.equal(chloe.classSize, 1);
  assert.equal(chloe.rank, 1);
  assert.equal(chloe.average, 7.5);
  assert.equal(chloe.subjects.find((subject) => subject.name === 'Mathématiques').average, 7.5);
  const lecture = chloe.subjects.find((subject) => subject.name === 'Lecture');
  assert.equal(lecture.counts, false);
  assert.equal(lecture.average, 18);
  assert.equal(lecture.averageOn10, 9);
});

test('buildBulletins filtre par élève ou par classe', () => {
  const state = sampleState();
  const single = buildBulletins(state, { studentId: 2 });
  assert.deepEqual(single.map((item) => item.studentName), ['Brahim']);
  assert.equal(single[0].rank, 2);
  assert.equal(single[0].appreciation.label, 'Passable');

  state.classFilter = '2';
  const scoped = buildBulletins(state);
  assert.deepEqual(scoped.map((item) => item.studentName), ['Chloé']);
  assert.equal(scoped[0].className, 'CM2');
});

test('buildBulletins gère les élèves sans note', () => {
  const state = sampleState();
  state.grades = [];
  const [alice] = buildBulletins(state, { studentId: 1 });
  assert.equal(alice.average, null);
  assert.equal(alice.rank, null);
  assert.equal(alice.appreciation.label, 'Non évalué');
  assert.ok(alice.subjects.every((subject) => subject.average === null));
});

test('buildBulletinsPdf produit un PDF valide, avec une page par bulletin', async () => {
  const state = sampleState();
  const bytes = buildBulletinsPdfBytes(state, { now: NOW });
  assert.ok(bytes instanceof Uint8Array);
  const text = Buffer.from(bytes).toString('latin1');
  assert.ok(text.startsWith('%PDF-1.4'));
  assert.ok(text.includes('/Count 3'));
  assert.ok(text.includes('Bulletin scolaire'));
  assert.ok(text.includes('Page 1 / 3'));
  const match = /startxref\n(\d+)\n%%EOF/.exec(text);
  assert.ok(match, 'startxref manquant');
  assert.ok(text.slice(Number(match[1])).startsWith('xref'));
  // Les accents et apostrophes sont encodés en WinAnsi (octal) sans casser le PDF.
  assert.ok(text.includes('\\311l\\350ve s\\351rieuse'));

  const single = buildBulletinsPdfBytes(state, { studentId: 1, now: NOW });
  const singleText = Buffer.from(single).toString('latin1');
  assert.ok(singleText.includes('/Count 1'));

  const blob = buildBulletinsPdf(state, { studentId: 1, now: NOW });
  assert.ok(blob instanceof Blob);
  assert.equal(blob.type, 'application/pdf');
  assert.equal(blob.size, single.length);
});

test('buildBulletinsPdf passe sur plusieurs pages si les matières sont nombreuses', () => {
  const state = sampleState();
  state.grades = [];
  state.students = [state.students[0]];
  state.subjects = Array.from({ length: 30 }, (_, index) => ({
    id: 100 + index,
    class_id: 1,
    name: `Matière ${index + 1}`,
    scale: 20,
    coefficient: 1,
    counts: true,
    rounding: 0,
  }));
  const bytes = buildBulletinsPdfBytes(state, { now: NOW });
  const text = Buffer.from(bytes).toString('latin1');
  const count = Number(/\/Count (\d+)/.exec(text)[1]);
  assert.ok(count >= 2, 'le bulletin long doit être paginé');
  assert.ok(text.includes('Page 1 / ' + count));
});

test('buildBulletinsPdf reporte les longues observations sur une page de suite', () => {
  const state = sampleState();
  state.students[0].notes = Array.from({ length: 1000 }, (_, index) => `Observation ${index + 1}`).join(' ');
  const bytes = buildBulletinsPdfBytes(state, { studentId: 1, now: NOW });
  const text = Buffer.from(bytes).toString('latin1');
  const count = Number(/\/Count (\d+)/.exec(text)[1]);
  assert.ok(count >= 2, 'les observations longues doivent être paginées');
  assert.ok(text.includes('OBSERVATIONS \\(suite\\)'));
});

test('buildBulletinsPdf conserve les noms longs sans troncature', () => {
  const state = sampleState();
  state.students = [
    {
      id: 1,
      name: 'Kouassi-Bamba Adjoua Marie-Antoinette Sylvie',
      class_id: 1,
      school_year: '2026-2027',
      sex: 'F',
      birthdate: '2018-03-12',
      notes: '',
    },
  ];
  state.grades = [{ id: 1, student_id: 1, subject_id: 10, value: 8 }];
  const bytes = buildBulletinsPdfBytes(state, { now: NOW });
  const text = Buffer.from(bytes).toString('latin1');
  // Le nom est réparti sur plusieurs lignes au lieu d'être coupé par une ellipse.
  assert.ok(!text.includes('\\205'), 'le nom ne doit pas être tronqué avec une ellipse');
  for (const part of ['Kouassi-Bamba', 'Adjoua', 'Marie-Antoinette', 'Sylvie']) {
    assert.ok(text.includes(part), `partie du nom absente du PDF : ${part}`);
  }

  // Le nom complet reste également lisible dans l'en-tête des pages de suite.
  state.subjects = Array.from({ length: 30 }, (_, index) => ({
    id: 100 + index,
    class_id: 1,
    name: `Matière ${index + 1}`,
    scale: 10,
    coefficient: 1,
    counts: true,
    rounding: 0,
  }));
  const multi = buildBulletinsPdfBytes(state, { now: NOW });
  const multiText = Buffer.from(multi).toString('latin1');
  assert.ok(Number(/\/Count (\d+)/.exec(multiText)[1]) >= 2, 'le bulletin long doit être paginé');
  assert.ok(!multiText.includes('\\205'), 'le nom ne doit pas être tronqué sur les pages de suite');
  assert.ok((multiText.match(/Sylvie/g) || []).length >= 2, 'nom complet absent d’une page de suite');
});

test('buildBulletinsPdf refuse une sélection vide', () => {
  const state = sampleState();
  state.classFilter = '1';
  state.students = [];
  assert.throws(() => buildBulletinsPdfBytes(state), /Aucun élève/);
});

test('bulletinFilename produit un nom lisible et assaini', () => {
  const state = sampleState();
  assert.equal(
    bulletinFilename(state, { now: NOW }),
    'bulletins-ecole-2026-2027-20261221.pdf',
  );
  assert.equal(
    bulletinFilename(state, { studentId: 3, now: NOW }),
    'bulletin-Chloe-2026-2027-20261221.pdf',
  );
  state.classFilter = '1';
  assert.equal(
    bulletinFilename(state, { now: NOW }),
    'bulletins-CP1-2026-2027-20261221.pdf',
  );
});
