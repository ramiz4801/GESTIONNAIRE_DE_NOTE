import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BACKUP_KIND,
  BACKUP_SCHEMA_VERSION,
  createBackup,
  parseBackup,
  serializeBackup,
  validateBackup,
} from '../../apps/offline/js/backup.js';

function validData() {
  return {
    classes: [
      { id: 1, name: 'CP1', order: 1 },
      { id: 2, name: 'CM2', order: 2 },
    ],
    settings: {
      activeSchoolYear: '2026-2027',
      schoolYears: ['2026-2027'],
      subjectsPerClassMigrated: true,
    },
    students: [
      {
        id: 1, name: 'Alice', class_id: 1, school_year: '2026-2027',
        sex: 'F', birthdate: '2018-03-12', birthplace: 'Bamako', notes: '',
      },
    ],
    subjects: [
      { id: 10, class_id: 1, name: 'Français', scale: 10, coefficient: 1, counts: true, rounding: 0 },
    ],
    grades: [
      { id: 100, student_id: 1, subject_id: 10, value: 7.5, created_at: '2026-12-01T10:00:00.000Z' },
    ],
  };
}

test('createBackup / serializeBackup / parseBackup font un aller-retour fidèle', () => {
  const data = validData();
  const payload = createBackup(data, { version: '1.5.2' });
  assert.equal(payload.schemaVersion, BACKUP_SCHEMA_VERSION);
  assert.equal(payload.kind, BACKUP_KIND);
  assert.equal(payload.appVersion, '1.5.2');
  assert.equal(payload.data.settings.subjectsPerClassMigrated, undefined);
  const parsed = parseBackup(serializeBackup(data, { version: '1.5.2' }));
  assert.deepEqual(parsed.data.students, data.students);
  assert.deepEqual(parsed.data.subjects, data.subjects);
  assert.deepEqual(parsed.data.grades, data.grades);
  assert.deepEqual(parsed.data.classes, data.classes);
  assert.deepEqual(parsed.data.settings, { schoolYears: ['2026-2027'], activeSchoolYear: '2026-2027' });
});

test('validateBackup rejette les sauvegardes incohérentes', () => {
  const cases = [
    [null, /objet JSON/],
    [{ schemaVersion: 2, data: {} }, /Version/],
    [{ schemaVersion: 1, data: {} }, /élèves/],
  ];
  for (const [payload, pattern] of cases) {
    assert.throws(() => validateBackup(payload), pattern);
  }
  let data = validData();
  data.grades[0].value = 12; // > barème /10
  assert.throws(
    () => validateBackup({ schemaVersion: 1, data }),
    /valeur invalide/,
  );

  data = validData();
  data.grades[0].student_id = 999;
  assert.throws(
    () => validateBackup({ schemaVersion: 1, data }),
    /élève 999 introuvable/,
  );

  data = validData();
  data.students.push({ ...data.students[0] });
  assert.throws(
    () => validateBackup({ schemaVersion: 1, data }),
    /Élève en double/,
  );

  data = validData();
  data.students[0].birthdate = '2018-02-30';
  assert.throws(
    () => validateBackup({ schemaVersion: 1, data }),
    /date de naissance invalide/,
  );

  data = validData();
  data.settings.schoolYears = ['2026-2028'];
  assert.throws(
    () => validateBackup({ schemaVersion: 1, data }),
    /deux années consécutives/,
  );
});

test('validateBackup accepte une ancienne sauvegarde sans lieu de naissance', () => {
  const data = validData();
  delete data.students[0].birthplace;
  const parsed = validateBackup({ schemaVersion: 1, data });
  assert.equal(parsed.data.students[0].birthplace, '');
});

test('parseBackup refuse un JSON illisible', () => {
  assert.throws(() => parseBackup('{'), /JSON invalide/);
});
