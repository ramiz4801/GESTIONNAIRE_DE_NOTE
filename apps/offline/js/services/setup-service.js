/* Application de l'assistant de première configuration.
 *
 * La saisie est planifiée par `domain/setup.js`, puis toutes les écritures
 * (année, classes, matières, premier élève) sont appliquées dans une seule
 * transaction IndexedDB multi-magasins : en cas d'erreur, rien n'est modifié. */

import { planSetup } from '../domain/setup.js';
import { validateStudent } from '../domain/validation.js';
import { normalizeSubject, normalizeSubjectKey } from '../subjects.js';
import { UNASSIGNED_CLASS_ID } from '../domain/school.js';

function reqp(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

function thrownError(tx) {
  return tx.error || new Error('Transaction interrompue.');
}

export async function applySetup(db, input) {
  const stores = ['classes', 'subjects', 'grades', 'students', 'settings'];
  if (db.objectStoreNames.contains('class_subjects')) stores.push('class_subjects');
  const tx = db.transaction(stores, 'readwrite');
  try {
    const [classes, subjects, grades, students, settingsRows] = await Promise.all([
      reqp(tx.objectStore('classes').getAll()),
      reqp(tx.objectStore('subjects').getAll()),
      reqp(tx.objectStore('grades').getAll()),
      reqp(tx.objectStore('students').getAll()),
      reqp(tx.objectStore('settings').getAll()),
    ]);
    const settings = Object.fromEntries(settingsRows.map((row) => [row.key, row.value]));
    const existing = { classes, subjects, grades, students, settings };
    const plan = planSetup(input, existing);

    const settingsStore = tx.objectStore('settings');
    const years = Array.isArray(settings.schoolYears) ? [...settings.schoolYears] : [];
    if (!years.includes(plan.schoolYear)) years.push(plan.schoolYear);
    years.sort();
    settingsStore.put({ key: 'schoolYears', value: years });
    settingsStore.put({ key: 'activeSchoolYear', value: plan.schoolYear });

    const classStore = tx.objectStore('classes');
    const subjectStore = tx.objectStore('subjects');
    const gradeStore = tx.objectStore('grades');
    const studentStore = tx.objectStore('students');
    const deletedClassIds = new Set(plan.deleteClassIds.map(Number));
    const deletedSubjectIds = new Set(
      subjects
        .filter((subject) => deletedClassIds.has(Number(subject.class_id)))
        .map((subject) => Number(subject.id)),
    );

    for (const classId of deletedClassIds) {
      classStore.delete(classId);
      if (stores.includes('class_subjects')) {
        const rows = await reqp(
          tx.objectStore('class_subjects').index('class_id').getAll(IDBKeyRange.only(classId)),
        );
        for (const row of rows) tx.objectStore('class_subjects').delete(row.id);
      }
    }
    for (const subjectId of deletedSubjectIds) subjectStore.delete(subjectId);
    for (const grade of grades) {
      if (deletedSubjectIds.has(Number(grade.subject_id))) gradeStore.delete(grade.id);
    }

    const remainingClasses = classes.filter((klass) => !deletedClassIds.has(Number(klass.id)));
    let order = remainingClasses
      .filter((klass) => Number(klass.id) !== UNASSIGNED_CLASS_ID)
      .reduce((max, klass) => Math.max(max, Number(klass.order) || 0), 0);
    const createdClasses = [];
    for (const name of plan.newClassNames) {
      order += 1;
      const record = { name, order: Math.min(order, 98) };
      const id = await reqp(classStore.add(record));
      createdClasses.push({ ...record, id });
    }
    const allClasses = [...remainingClasses, ...createdClasses];
    const classByName = new Map(
      allClasses.map((klass) => [String(klass.name).trim().toLowerCase(), klass]),
    );

    const remainingSubjects = subjects.filter(
      (subject) => !deletedSubjectIds.has(Number(subject.id))
        && !deletedClassIds.has(Number(subject.class_id)),
    );
    const subjectKeys = new Map();
    for (const subject of remainingSubjects) {
      const classId = Number(subject.class_id);
      if (!subjectKeys.has(classId)) subjectKeys.set(classId, new Set());
      subjectKeys.get(classId).add(normalizeSubjectKey(subject.name));
    }

    let createdSubjects = 0;
    let skippedSubjects = 0;
    for (const className of plan.targetClassNames) {
      const klass = classByName.get(String(className).trim().toLowerCase());
      if (!klass) throw new Error(`Classe « ${className} » introuvable.`);
      const classId = Number(klass.id);
      if (!subjectKeys.has(classId)) subjectKeys.set(classId, new Set());
      const keys = subjectKeys.get(classId);
      for (const subject of plan.subjects) {
        const key = normalizeSubjectKey(subject.name);
        if (keys.has(key)) {
          skippedSubjects += 1;
          continue;
        }
        const record = normalizeSubject({
          ...subject,
          class_id: classId,
        });
        await reqp(subjectStore.add({
          ...record,
          created_at: new Date().toISOString(),
        }));
        keys.add(key);
        createdSubjects += 1;
      }
    }

    let createdStudent = '';
    if (plan.student) {
      const klass = classByName.get(String(plan.student.className).trim().toLowerCase());
      if (!klass) throw new Error(`Classe « ${plan.student.className} » introuvable.`);
      const studentInput = {
        name: plan.student.name,
        class_id: Number(klass.id),
        school_year: plan.schoolYear,
        sex: plan.student.sex,
        birthdate: plan.student.birthdate,
        birthplace: plan.student.birthplace,
        notes: plan.student.notes,
      };
      const validated = validateStudent(
        { ...existing, classes: allClasses, activeYear: plan.schoolYear },
        studentInput,
        { defaultSchoolYear: plan.schoolYear },
      );
      await reqp(studentStore.add({
        ...validated,
        created_at: new Date().toISOString(),
      }));
      createdStudent = plan.student.name;
    }

    await txDone(tx);
    return {
      schoolYear: plan.schoolYear,
      createdClasses: plan.newClassNames.length,
      deletedClasses: plan.deleteClassIds.length,
      createdSubjects,
      skippedSubjects,
      createdStudent,
    };
  } catch (error) {
    try { tx.abort(); } catch (_) { /* transaction déjà terminée */ }
    throw error;
  }
}
