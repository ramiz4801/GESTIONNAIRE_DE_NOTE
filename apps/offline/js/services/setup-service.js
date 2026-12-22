/* Application IndexedDB de l'assistant de première configuration. */

import {
  getAllData,
  addClass,
  deleteClass,
  addSchoolYear,
  setActiveSchoolYear,
  addSubject,
  addStudent,
} from '../db.js';
import { planSetup } from '../domain/setup.js';
import { normalizeSubjectKey } from '../subjects.js';

export async function applySetup(db, input) {
  const existing = await getAllData(db);
  const plan = planSetup(input, existing);

  if (plan.newYear) await addSchoolYear(db, plan.schoolYear);
  else await setActiveSchoolYear(db, plan.schoolYear);

  for (const id of plan.deleteClassIds) await deleteClass(db, id);
  for (const name of plan.newClassNames) await addClass(db, name);

  const data = await getAllData(db);
  const classByName = new Map(
    data.classes.map((klass) => [String(klass.name).trim().toLowerCase(), klass]),
  );
  const subjectKeys = new Map();
  for (const subject of data.subjects) {
    const classId = Number(subject.class_id);
    if (!subjectKeys.has(classId)) subjectKeys.set(classId, new Set());
    subjectKeys.get(classId).add(normalizeSubjectKey(subject.name));
  }

  let createdSubjects = 0;
  let skippedSubjects = 0;
  for (const className of plan.targetClassNames) {
    const klass = classByName.get(className.trim().toLowerCase());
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
      await addSubject(db, {
        name: subject.name,
        class_id: classId,
        scale: subject.scale,
        coefficient: subject.coefficient,
        counts: subject.counts,
        rounding: subject.rounding,
      });
      keys.add(key);
      createdSubjects += 1;
    }
  }

  let createdStudent = '';
  if (plan.student) {
    const klass = classByName.get(plan.student.className.trim().toLowerCase());
    if (!klass) throw new Error(`Classe « ${plan.student.className} » introuvable.`);
    await addStudent(db, {
      name: plan.student.name,
      class_id: Number(klass.id),
      school_year: plan.schoolYear,
      sex: plan.student.sex,
      birthdate: plan.student.birthdate,
      notes: plan.student.notes,
    });
    createdStudent = plan.student.name;
  }

  return {
    schoolYear: plan.schoolYear,
    createdClasses: plan.newClassNames.length,
    deletedClasses: plan.deleteClassIds.length,
    createdSubjects,
    skippedSubjects,
    createdStudent,
  };
}
