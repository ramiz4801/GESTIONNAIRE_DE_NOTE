import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SETUP_SUBJECTS,
  normalizeSetupSubjects,
  planSetup,
  validateSetupYear,
} from '../../apps/offline/js/domain/setup.js';

function existingData() {
  return {
    classes: [
      { id: 1, name: 'CP1', order: 1 },
      { id: 2, name: 'CP2', order: 2 },
      { id: 3, name: 'CE1', order: 3 },
      { id: 7, name: 'Non affecté', order: 99 },
    ],
    students: [
      { id: 1, name: 'Alice', class_id: 2, school_year: '2026-2027' },
    ],
    subjects: [],
    settings: { schoolYears: ['2026-2027'], activeSchoolYear: '2026-2027' },
  };
}

test('validateSetupYear accepte une année consécutive et rejette le reste', () => {
  assert.equal(validateSetupYear('2026-2027'), '2026-2027');
  assert.throws(() => validateSetupYear('2026'), /format attendu/);
  assert.throws(() => validateSetupYear('2026-2028'), /deux années consécutives/);
});

test('normalizeSetupSubjects normalise, ignore les lignes désactivées et valide', () => {
  const subjects = normalizeSetupSubjects([
    ...DEFAULT_SETUP_SUBJECTS,
    { enabled: false, name: 'Ignorée', scale: 20, coefficient: 2 },
    { name: 'Anglais', scale: 20, coefficient: '' },
  ]);
  assert.equal(subjects.length, 4);
  assert.deepEqual(subjects[0], {
    name: 'Mathématiques', scale: 20, coefficient: 2, counts: true, rounding: 0,
  });
  assert.equal(subjects[3].coefficient, 2);
  assert.throws(
    () => normalizeSetupSubjects([
      { name: 'Français', scale: 10, coefficient: 1 },
      { name: ' francais ', scale: 20, coefficient: 2 },
    ]),
    /apparaît en double/,
  );
  assert.throws(
    () => normalizeSetupSubjects([{ name: 'Maths', scale: 20, coefficient: 101 }]),
    /coefficient doit être compris entre 0 et 100/,
  );
  assert.throws(
    () => normalizeSetupSubjects([{ name: 'Maths', scale: 15, coefficient: 1 }]),
    /barème doit être sur 10 ou sur 20/,
  );
  assert.throws(
    () => normalizeSetupSubjects([{ name: '  ', scale: 20, coefficient: 1 }]),
    /nom est requis/,
  );
});

test('planSetup conserve les classes protégées, supprime les classes vides non retenues', () => {
  const plan = planSetup({
    schoolYear: '2026-2027',
    keepClassIds: [1, 7],
    newClassNames: ['CE2'],
    subjects: [
      { name: 'Mathématiques', scale: 20, coefficient: 2 },
      { name: 'Français', scale: 10, coefficient: 1 },
    ],
    student: {
      name: 'Aminata Traoré',
      className: 'CE2',
      sex: 'F',
      birthdate: '12/03/2018',
      birthplace: '  Bamako  ',
      notes: '  Nouvelle élève  ',
    },
  }, existingData());

  assert.equal(plan.schoolYear, '2026-2027');
  assert.equal(plan.newYear, false);
  assert.deepEqual(plan.keepClassIds, [1, 2]);
  assert.deepEqual(plan.deleteClassIds, [3]);
  assert.deepEqual(plan.newClassNames, ['CE2']);
  assert.deepEqual(plan.targetClassNames, ['CP1', 'CP2', 'CE2']);
  assert.equal(plan.subjects.length, 2);
  assert.deepEqual(plan.student, {
    name: 'Aminata Traoré',
    className: 'CE2',
    sex: 'F',
    birthdate: '2018-03-12',
    birthplace: 'Bamako',
    notes: 'Nouvelle élève',
  });
});

test('planSetup gère une nouvelle année et les erreurs de saisie', () => {
  const base = {
    schoolYear: '2027-2028',
    keepClassIds: [1],
    newClassNames: [],
    subjects: [{ name: 'Français', scale: 10, coefficient: 1 }],
    student: null,
  };
  const plan = planSetup(base, existingData());
  assert.equal(plan.newYear, true);
  assert.deepEqual(plan.targetClassNames, ['CP1', 'CP2']);

  assert.throws(
    () => planSetup({ ...base, keepClassIds: [], newClassNames: [] }, {
      ...existingData(),
      students: [],
    }),
    /au moins une classe/,
  );

  assert.throws(
    () => planSetup({ ...base, newClassNames: ['cp1'] }, existingData()),
    /existe déjà/,
  );

  assert.throws(
    () => planSetup({
      ...base,
      student: { name: 'Alice', className: 'CM2', birthdate: '' },
    }, existingData()),
    /introuvable/,
  );

  assert.throws(
    () => planSetup({
      ...base,
      student: { name: 'Alice', className: 'CP1', birthdate: '29/02/2015' },
    }, existingData()),
    /Date de naissance invalide/,
  );

  assert.equal(planSetup({
    ...base,
    student: { name: '  ', className: 'CP1', birthdate: '' },
  }, existingData()).student, null);
});
