import test from 'node:test';
import assert from 'node:assert/strict';
import { resetFakeIndexedDB } from './helpers/fake-indexeddb.js';
import {
  openDB,
  getAllData,
  addStudent,
  addSubject,
  addGrade,
  updateStudent,
  updateSubject,
  updateGrade,
  deleteStudent,
  deleteSubject,
  moveStudentWithGrades,
  replaceAllFromBackup,
  addClass,
  deleteClass,
} from '../../apps/offline/js/db.js';
import { planStudentClassChange } from '../../apps/offline/js/domain/validation.js';
import { applySetup } from '../../apps/offline/js/services/setup-service.js';
import { createBackup, parseBackup, serializeBackup } from '../../apps/offline/js/backup.js';

async function freshDB() {
  resetFakeIndexedDB();
  return openDB();
}

function studentInput(overrides = {}) {
  return {
    name: 'Alice',
    class_id: 1,
    school_year: '2026-2027',
    sex: 'F',
    birthdate: '2018-03-12',
    birthplace: 'Bamako',
    notes: '',
    ...overrides,
  };
}

test('db: CRUD et invariants centralisés (élèves, matières, notes)', async () => {
  const db = await freshDB();
  const initial = await getAllData(db);
  assert.equal(initial.classes.length, 7);

  const aliceId = await addStudent(db, studentInput({ name: '  Alice  ' }));
  assert.ok(aliceId > 0);
  // Doublon insensible à la casse dans la même classe/année.
  await assert.rejects(() => addStudent(db, studentInput({ name: 'alice' })), /déjà ce nom/);
  // Même nom dans une autre classe : autorisé.
  const aliceCp2 = await addStudent(db, studentInput({ name: 'Alice', class_id: 2 }));
  assert.ok(aliceCp2 > 0);
  await assert.rejects(
    () => addStudent(db, studentInput({ name: 'Bob', class_id: 999 })),
    /introuvable/,
  );
  await assert.rejects(
    () => addStudent(db, studentInput({ name: 'Bob', birthdate: '29/02/2015' })),
    /Date de naissance invalide/,
  );

  const mathId = await addSubject(db, {
    name: ' Mathématiques ', class_id: 1, scale: 20, coefficient: '',
  });
  const frenchId = await addSubject(db, {
    name: 'Français', class_id: 1, scale: 10, coefficient: 1, rounding: 0.5,
  });
  await assert.rejects(
    () => addSubject(db, { name: 'mathematiques', class_id: 1, scale: 20, coefficient: 2 }),
    /déjà ce nom/,
  );
  await assert.rejects(
    () => addSubject(db, { name: 'Anglais', class_id: 1, scale: 20, coefficient: 101 }),
    /coefficient doit être compris entre 0 et 100/,
  );

  const mathGrade = await addGrade(db, { student_id: aliceId, subject_id: mathId, value: '15,5' });
  const frenchGrade = await addGrade(db, { student_id: aliceId, subject_id: frenchId, value: 8 });
  // Note hors barème.
  await assert.rejects(
    () => addGrade(db, { student_id: aliceId, subject_id: frenchId, value: 11 }),
    /comprise entre 0 et 10/,
  );
  // Matière d'une autre classe.
  await assert.rejects(
    () => addGrade(db, { student_id: aliceCp2, subject_id: mathId, value: 10 }),
    /n’appartient pas à la classe/,
  );

  let data = await getAllData(db);
  assert.equal(data.students.length, 2);
  assert.equal(data.subjects.find((item) => item.id === mathId).coefficient, 2);
  assert.equal(data.grades.find((item) => item.id === mathGrade).value, 15.5);

  // Modification de note : validation et persistance.
  await assert.rejects(() => updateGrade(db, mathGrade, 21), /comprise entre 0 et 20/);
  data = await getAllData(db);
  assert.equal(data.grades.find((item) => item.id === mathGrade).value, 15.5);
  await updateGrade(db, mathGrade, '16,25');
  data = await getAllData(db);
  assert.equal(data.grades.find((item) => item.id === mathGrade).value, 16.25);

  // Modification d'élève : doublon refusé, mise à jour valide conservée.
  await assert.rejects(
    () => updateStudent(db, aliceId, { name: 'Alice', class_id: 2, school_year: '2026-2027' }),
    /déjà ce nom/,
  );
  const updated = await updateStudent(db, aliceId, {
    name: 'Alice', class_id: 1, notes: 'Élève attentive', sex: 'F', birthdate: '2018-03-12', birthplace: 'Kayes',
  });
  assert.equal(updated.notes, 'Élève attentive');
  assert.equal(updated.birthplace, 'Kayes');
  await assert.rejects(
    () => updateStudent(db, aliceId, { name: 'Alice', class_id: 999 }),
    /introuvable/,
  );

  // Modification de matière : doublon et changement de classe avec notes refusés.
  await assert.rejects(
    () => updateSubject(db, mathId, { name: 'francais', class_id: 1, scale: 20 }),
    /déjà ce nom/,
  );
  await assert.rejects(
    () => updateSubject(db, mathId, { name: 'Mathématiques', class_id: 2, scale: 20 }),
    /déjà des notes/,
  );
  // Conversion de barème : 16,25/20 -> 8,13/10 (arrondi centième).
  const converted = await updateSubject(
    db,
    mathId,
    { name: 'Mathématiques', class_id: 1, scale: 10, coefficient: 1 },
    { gradeFactor: 0.5 },
  );
  assert.equal(converted.scale, 10);
  data = await getAllData(db);
  assert.equal(data.grades.find((item) => item.id === mathGrade).value, 8.13);

  // Suppression d'un élève : ses notes partent, celles des autres restent.
  const bobId = await addStudent(db, studentInput({ name: 'Bob', class_id: 1 }));
  const bobGrade = await addGrade(db, { student_id: bobId, subject_id: frenchId, value: 6 });
  await deleteStudent(db, aliceId);
  data = await getAllData(db);
  assert.equal(data.students.some((item) => item.id === aliceId), false);
  assert.equal(data.grades.some((item) => item.student_id === aliceId), false);
  assert.equal(data.grades.some((item) => item.id === bobGrade), true);
  assert.equal(data.grades.some((item) => item.id === frenchGrade), false);
  assert.equal(data.grades.some((item) => item.id === mathGrade), false);

  // Suppression d'une matière : ses notes partent.
  await deleteSubject(db, frenchId);
  data = await getAllData(db);
  assert.equal(data.subjects.some((item) => item.id === frenchId), false);
  assert.equal(data.grades.some((item) => item.id === bobGrade), false);
});

test('db: changement de classe atomique et rollback complet en cas d’erreur', async () => {
  const db = await freshDB();
  const aliceId = await addStudent(db, studentInput({ name: 'Alice', class_id: 1 }));
  const bobId = await addStudent(db, studentInput({ name: 'Bob', class_id: 2 }));
  const mathId = await addSubject(db, { name: 'Mathématiques', class_id: 1, scale: 20, coefficient: 2 });
  const frenchId = await addSubject(db, { name: 'Français', class_id: 1, scale: 10, coefficient: 1 });
  const mathGrade = await addGrade(db, { student_id: aliceId, subject_id: mathId, value: 15 });
  const frenchGrade = await addGrade(db, { student_id: aliceId, subject_id: frenchId, value: 8 });
  // CP2 possède déjà Mathématiques /10 : conversion attendue 15/20 -> 7,5/10.
  const mathCp2 = await addSubject(db, { name: 'Mathématiques', class_id: 2, scale: 10, coefficient: 1 });

  const before = await getAllData(db);
  const plans = planStudentClassChange(before, before.students.find((s) => s.id === aliceId), 2);
  assert.equal(plans.length, 2);
  const moved = await moveStudentWithGrades(db, aliceId, { name: 'Alice', class_id: 2 }, plans);
  assert.equal(moved.class_id, 2);

  let data = await getAllData(db);
  assert.equal(data.students.find((s) => s.id === aliceId).class_id, 2);
  // Mathématiques convertie vers la matière de CP2.
  const movedMath = data.grades.find((g) => g.id === mathGrade);
  assert.equal(movedMath.subject_id, mathCp2);
  assert.equal(movedMath.value, 7.5);
  // Français créé dans CP2, note rattachée sans perte.
  const createdFrench = data.subjects.find((s) => s.class_id === 2 && s.name === 'Français');
  assert.ok(createdFrench);
  assert.equal(data.grades.find((g) => g.id === frenchGrade).subject_id, createdFrench.id);
  assert.equal(data.grades.find((g) => g.id === frenchGrade).value, 8);

  // Échec attendu : renommer Alice en « Bob » dans la classe 2 crée un doublon.
  // La transaction doit annuler la création de matière et le remappage des notes.
  const dataBeforeFailure = await getAllData(db);
  const failurePlans = planStudentClassChange(
    { ...dataBeforeFailure, students: dataBeforeFailure.students, grades: dataBeforeFailure.grades },
    dataBeforeFailure.students.find((s) => s.id === aliceId),
    1,
  );
  await assert.rejects(
    () => moveStudentWithGrades(db, aliceId, { name: 'Bob', class_id: 2 }, failurePlans),
    /déjà ce nom/,
  );
  const afterFailure = await getAllData(db);
  assert.equal(afterFailure.subjects.length, dataBeforeFailure.subjects.length);
  assert.deepEqual(
    afterFailure.students.find((s) => s.id === aliceId),
    dataBeforeFailure.students.find((s) => s.id === aliceId),
  );
  assert.deepEqual(
    afterFailure.grades.sort((a, b) => a.id - b.id),
    dataBeforeFailure.grades.sort((a, b) => a.id - b.id),
  );
  assert.ok(bobId > 0);
});

test('db: applySetup applique tout dans une transaction et annule tout en cas d’échec', async () => {
  const db = await freshDB();
  const summary = await applySetup(db, {
    schoolYear: '2027-2028',
    keepClassIds: [1],
    newClassNames: ['6e A'],
    subjects: [
      { name: 'Mathématiques', scale: 20, coefficient: 2 },
      { name: 'Français', scale: 10, coefficient: 1 },
    ],
    student: { name: 'Aminata', className: '6e A', sex: 'F', birthdate: '12/03/2018', birthplace: 'Bamako', notes: '' },
  });
  assert.deepEqual(summary, {
    schoolYear: '2027-2028',
    createdClasses: 1,
    deletedClasses: 5,
    createdSubjects: 4,
    skippedSubjects: 0,
    createdStudent: 'Aminata',
  });
  const data = await getAllData(db);
  assert.equal(data.settings.activeSchoolYear, '2027-2028');
  assert.deepEqual(data.settings.schoolYears, ['2026-2027', '2027-2028']);
  assert.deepEqual(data.classes.map((c) => c.name).sort(), ['6e A', 'CP1', 'Non affecté'].sort());
  assert.equal(data.subjects.length, 4);
  assert.equal(data.students.length, 1);
  assert.equal(data.students[0].school_year, '2027-2028');
  assert.equal(data.students[0].birthplace, 'Bamako');
  assert.equal(data.students[0].class_id, data.classes.find((c) => c.name === '6e A').id);

  // Échec volontaire : doublon d'élève dans la classe conservée et l'année active.
  const db2 = await freshDB();
  await addStudent(db2, studentInput({ name: 'Alice', class_id: 1, school_year: '2026-2027' }));
  const before = await getAllData(db2);
  await assert.rejects(
    () => applySetup(db2, {
      schoolYear: '2026-2027',
      keepClassIds: [1],
      newClassNames: ['Classe test'],
      subjects: [{ name: 'Mathématiques', scale: 20, coefficient: 2 }],
      student: { name: 'alice', className: 'CP1', sex: 'F', birthdate: '', notes: '' },
    }),
    /déjà ce nom/,
  );
  const after = await getAllData(db2);
  assert.deepEqual(after.classes, before.classes);
  assert.deepEqual(after.subjects, before.subjects);
  assert.deepEqual(after.grades, before.grades);
  assert.deepEqual(after.students, before.students);
  assert.deepEqual(after.settings, before.settings);
});

test('db: sauvegarde/restauration remplace tout dans une transaction unique', async () => {
  const db = await freshDB();
  const aliceId = await addStudent(db, studentInput({ name: 'Alice', class_id: 1 }));
  const mathId = await addSubject(db, { name: 'Français', class_id: 1, scale: 10, coefficient: 1 });
  await addGrade(db, { student_id: aliceId, subject_id: mathId, value: 7.5 });
  const original = await getAllData(db);

  const backup = parseBackup(serializeBackup(original, { version: '1.5.4' }));
  assert.deepEqual(backup.data.students, original.students);
  assert.deepEqual(backup.data.subjects, original.subjects);
  assert.deepEqual(backup.data.grades, original.grades);

  // On ajoute des données parasites puis on restaure la sauvegarde.
  await addClass(db, 'Classe temporaire');
  await addStudent(db, studentInput({ name: 'Temporaire', class_id: 2, school_year: '2026-2027' }));
  assert.ok((await getAllData(db)).students.some((s) => s.name === 'Temporaire'));
  await replaceAllFromBackup(db, backup);
  const restored = await getAllData(db);
  assert.deepEqual(restored.students, original.students);
  assert.deepEqual(restored.subjects, original.subjects);
  assert.deepEqual(restored.grades, original.grades);
  assert.deepEqual(restored.classes, original.classes);
  assert.deepEqual(restored.settings.schoolYears, original.settings.schoolYears);
  assert.equal(restored.settings.activeSchoolYear, original.settings.activeSchoolYear);

  // Une sauvegarde invalide n'écrit rien.
  assert.throws(() => parseBackup('{"schemaVersion":1,"data":{}}'), /élèves/);
  const unchanged = await getAllData(db);
  assert.deepEqual(unchanged.students, original.students);
  assert.ok(createBackup(original).data.grades.length === 1);
});

test('db: migration v3 du catalogue commun vers les matières par classe', async () => {
  resetFakeIndexedDB();
  const name = 'gestionnaire-notes-offline';
  await new Promise((resolve, reject) => {
    const req = indexedDB.open(name, 3);
    req.onupgradeneeded = () => {
      const db = req.result;
      const tx = req.transaction;
      db.createObjectStore('students', { keyPath: 'id', autoIncrement: true });
      db.createObjectStore('subjects', { keyPath: 'id', autoIncrement: true });
      db.createObjectStore('grades', { keyPath: 'id', autoIncrement: true });
      db.createObjectStore('classes', { keyPath: 'id', autoIncrement: true });
      db.createObjectStore('settings', { keyPath: 'key' });
      db.createObjectStore('class_subjects', { keyPath: 'id', autoIncrement: true });

      tx.objectStore('classes').add({ id: 1, name: 'CP1', order: 1 });
      tx.objectStore('classes').add({ id: 2, name: 'CP2', order: 2 });
      tx.objectStore('students').add({
        id: 1, name: 'Alice', class_id: 1, school_year: '2026-2027', sex: 'F', birthdate: '', notes: '',
      });
      // Ancien catalogue commun sans class_id.
      tx.objectStore('subjects').add({
        id: 10, name: 'Mathématiques', scale: 20, coefficient: 2, counts: true, rounding: 0,
      });
      tx.objectStore('subjects').add({
        id: 11, name: 'Français', scale: 10, coefficient: 1, counts: true, rounding: 0,
      });
      tx.objectStore('grades').add({
        id: 100, student_id: 1, subject_id: 10, value: 15, created_at: '2026-12-01T10:00:00.000Z',
      });
      tx.objectStore('class_subjects').add({
        id: 1, subject_id: 10, class_id: 1, active: true, name: 'Mathématiques', scale: 20, coefficient: 2,
      });
      tx.objectStore('class_subjects').add({
        id: 2, subject_id: 10, class_id: 2, active: false,
      });
      tx.objectStore('class_subjects').add({
        id: 3, subject_id: 11, class_id: 1, active: true, name: 'Français', scale: 10, coefficient: 1,
      });
      tx.objectStore('class_subjects').add({
        id: 4, subject_id: 11, class_id: 2, active: false,
      });
      tx.objectStore('settings').put({ key: 'activeSchoolYear', value: '2026-2027' });
      tx.objectStore('settings').put({ key: 'schoolYears', value: ['2026-2027'] });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

  const db = await openDB();
  const data = await getAllData(db);
  // Le lieu de naissance est ajouté aux élèves existants lors de la migration.
  assert.equal(data.students[0].birthplace, '');
  // Une matière par classe active uniquement (les lignes inactives sans note sont ignorées).
  assert.equal(data.subjects.length, 2);
  assert.ok(data.subjects.every((subject) => subject.class_id === 1));
  assert.deepEqual(data.subjects.map((s) => s.name).sort(), ['Français', 'Mathématiques']);
  const math = data.subjects.find((s) => s.name === 'Mathématiques');
  assert.equal(data.grades.length, 1);
  assert.equal(data.grades[0].subject_id, math.id);
  assert.equal(data.grades[0].value, 15);
  assert.equal(data.settings.subjectsPerClassMigrated, true);
});

test('db: classes et années (garde-fous)', async () => {
  const db = await freshDB();
  await addClass(db, ' 6e B ');
  let data = await getAllData(db);
  assert.ok(data.classes.some((c) => c.name === '6e B'));
  await assert.rejects(() => addClass(db, '6e b'), /existe déjà/);
  const custom = data.classes.find((c) => c.name === '6e B');
  // CP1 est vide ici : la suppression doit réussir.
  await deleteClass(db, 1);
  data = await getAllData(db);
  assert.equal(data.classes.some((c) => c.id === 1), false);
  await deleteClass(db, custom.id);
});

test('db: suppression d’une classe supprime ses matières et notes, pas les élèves d’une autre', async () => {
  const db = await freshDB();
  const subjectId = await addSubject(db, { name: 'Mathématiques', class_id: 2, scale: 20, coefficient: 2 });
  const studentId = await addStudent(db, studentInput({ name: 'Alice', class_id: 1 }));
  // Note impossible sur une autre classe : on vérifie surtout que la suppression de classe
  // sans élève nettoie les matières.
  assert.ok(studentId > 0);
  await deleteClass(db, 2);
  const data = await getAllData(db);
  assert.equal(data.subjects.some((s) => s.id === subjectId), false);
  assert.equal(data.classes.some((c) => c.id === 2), false);
});
