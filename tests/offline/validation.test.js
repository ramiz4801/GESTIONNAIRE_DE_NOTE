import test from 'node:test';
import assert from 'node:assert/strict';
import {
  planStudentClassChange,
  validateGrade,
  validateStudent,
  validateSubject,
} from '../../apps/offline/js/domain/validation.js';

function baseData() {
  return {
    classes: [
      { id: 1, name: 'CP1', order: 1 },
      { id: 2, name: 'CP2', order: 2 },
      { id: 7, name: 'Non affecté', order: 99 },
    ],
    students: [
      { id: 1, name: 'Alice', class_id: 1, school_year: '2026-2027' },
      { id: 2, name: 'Brahim', class_id: 2, school_year: '2026-2027' },
    ],
    subjects: [
      { id: 10, name: 'Mathématiques', class_id: 1, scale: 20, coefficient: 2, counts: true, rounding: 0 },
      { id: 11, name: 'Français', class_id: 1, scale: 10, coefficient: 1, counts: true, rounding: 0 },
    ],
    grades: [
      { id: 100, student_id: 1, subject_id: 10, value: 15 },
      { id: 101, student_id: 1, subject_id: 11, value: 8 },
    ],
    settings: { activeSchoolYear: '2026-2027', schoolYears: ['2026-2027'] },
  };
}

test('validateStudent normalise, vérifie classe, doublon et date', () => {
  const data = baseData();
  const valid = validateStudent(data, {
    name: '  Aminata  ',
    class_id: '1',
    school_year: '2026-2027',
    sex: 'F',
    birthdate: '12/03/2018',
    birthplace: '  Bamako  ',
    notes: '  Nouvelle  ',
  });
  assert.deepEqual(valid, {
    name: 'Aminata',
    class_id: 1,
    school_year: '2026-2027',
    sex: 'F',
    birthdate: '2018-03-12',
    birthplace: 'Bamako',
    notes: 'Nouvelle',
  });
  assert.throws(
    () => validateStudent(data, { name: 'alice', class_id: 1, school_year: '2026-2027' }),
    /déjà ce nom/,
  );
  // Même nom dans une autre classe/année : autorisé.
  assert.equal(
    validateStudent(data, { name: 'Alice', class_id: 2, school_year: '2026-2027' }).class_id,
    2,
  );
  // Modification de soi-même : pas de faux doublon.
  assert.equal(
    validateStudent(data, { name: 'Alice', class_id: 1, school_year: '2026-2027' }, { excludeId: 1 }).name,
    'Alice',
  );
  assert.throws(
    () => validateStudent(data, { name: 'Test', class_id: 999 }),
    /introuvable/,
  );
  assert.throws(
    () => validateStudent(data, { name: '', class_id: 1 }),
    /nom de l’élève est requis/,
  );
  assert.throws(
    () => validateStudent(data, { name: 'Test', class_id: 1, birthdate: '29/02/2015' }),
    /Date de naissance invalide/,
  );
  assert.throws(
    () => validateStudent(data, { name: 'Test', class_id: 1, birthplace: 'x'.repeat(101) }),
    /lieu de naissance est trop long/,
  );
});

test('validateSubject normalise, refuse doublon et changement de classe avec notes', () => {
  const data = baseData();
  const valid = validateSubject(data, {
    name: '  Français  ',
    class_id: 2,
    scale: 10,
    coefficient: '',
  });
  assert.deepEqual(valid, {
    class_id: 2,
    name: 'Français',
    scale: 10,
    coefficient: 1,
    counts: true,
    rounding: 0,
  });
  assert.throws(
    () => validateSubject(data, { name: 'mathematiques', class_id: 1, scale: 20 }),
    /déjà ce nom/,
  );
  assert.throws(
    () => validateSubject(data, { name: 'Histoire', class_id: 2, coefficient: 101 }),
    /coefficient doit être compris entre 0 et 100/,
  );
  assert.throws(
    () => validateSubject(data, { name: 'Mathématiques', class_id: 2, scale: 20 }, { excludeId: 10 }),
    /déjà des notes/,
  );
  // Changement de classe sans note : autorisé.
  data.grades = data.grades.filter((grade) => grade.subject_id !== 11);
  assert.equal(
    validateSubject(data, { name: 'Français', class_id: 2, scale: 10 }, { excludeId: 11 }).class_id,
    2,
  );
});

test('validateGrade exige élève, matière de la même classe et barème respecté', () => {
  const data = baseData();
  assert.deepEqual(validateGrade(data, { student_id: '1', subject_id: '11', value: '7,5' }), {
    student_id: 1,
    subject_id: 11,
    value: 7.5,
  });
  assert.throws(
    () => validateGrade(data, { student_id: 1, subject_id: 999, value: 5 }),
    /Matière introuvable/,
  );
  // Brahim est en CP2, la matière 10 appartient à CP1.
  assert.throws(
    () => validateGrade(data, { student_id: 2, subject_id: 10, value: 5 }),
    /n’appartient pas à la classe/,
  );
  assert.throws(
    () => validateGrade(data, { student_id: 1, subject_id: 11, value: 11 }),
    /comprise entre 0 et 10/,
  );
  assert.throws(
    () => validateGrade(data, { student_id: 1, subject_id: 11, value: '' }),
    /comprise entre 0 et 10/,
  );
  assert.throws(
    () => validateGrade(data, { student_id: 1, subject_id: 11, value: 'abc' }),
    /comprise entre 0 et 10/,
  );
});

test('planStudentClassChange rattache aux matières existantes et planifie les manquantes', () => {
  const data = baseData();
  data.subjects.push({
    id: 20, name: 'Mathématiques', class_id: 2, scale: 10, coefficient: 1, counts: true, rounding: 0,
  });
  const student = data.students[0];
  const plans = planStudentClassChange(data, student, 2);
  assert.equal(plans.length, 2);
  const math = plans.find((plan) => plan.source.id === 10);
  assert.equal(math.target.id, 20);
  assert.equal(math.created, false);
  assert.equal(math.factor, 0.5);
  const french = plans.find((plan) => plan.source.id === 11);
  assert.equal(french.target.id, null);
  assert.equal(french.target.class_id, 2);
  assert.equal(french.created, true);
  assert.equal(french.factor, 1);
  assert.deepEqual(planStudentClassChange(data, student, 1), []);
});
