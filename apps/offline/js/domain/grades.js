/* Calcul des moyennes par matière, moyennes générales et rangs. */

import { roundSubjectAverage, weightedGeneralAverage } from '../subjects.js';

export function buildGradeIndex(grades) {
  const index = new Map();
  for (const grade of grades) {
    const key = `${Number(grade.student_id)}|${Number(grade.subject_id)}`;
    let bucket = index.get(key);
    if (!bucket) {
      bucket = { sum: 0, count: 0 };
      index.set(key, bucket);
    }
    bucket.sum += Number(grade.value);
    bucket.count += 1;
  }
  return index;
}

export function subjectsByClass(data) {
  const map = new Map();
  for (const subject of data.subjects || []) {
    const classId = Number(subject.class_id);
    let list = map.get(classId);
    if (!list) {
      list = [];
      map.set(classId, list);
    }
    list.push(subject);
  }
  return map;
}

/**
 * Moyenne de chaque matière (arrondie selon la matière), moyenne générale /10
 * pondérée par les coefficients, classement avec rangs ex æquo.
 */
export function compute(data, students = data.students) {
  const gradeIndex = buildGradeIndex(data.grades);
  const byClass = subjectsByClass(data);
  const studentStats = {};
  for (const student of students) {
    const weighted = [];
    const perSubject = {};
    for (const subject of byClass.get(Number(student.class_id)) || []) {
      const bucket = gradeIndex.get(`${Number(student.id)}|${Number(subject.id)}`);
      if (!bucket || !bucket.count) continue;
      const average = roundSubjectAverage(bucket.sum / bucket.count, subject);
      perSubject[subject.id] = average;
      weighted.push({
        average,
        scale: subject.scale,
        coefficient: subject.coefficient,
        counts: subject.counts !== false,
      });
    }
    studentStats[student.id] = {
      average: weightedGeneralAverage(weighted),
      perSubject,
    };
  }

  const averages = students
    .map((student) => ({ student, average: studentStats[student.id].average }))
    .filter((entry) => entry.average !== null)
    .sort((a, b) => b.average - a.average || a.student.name.localeCompare(b.student.name, 'fr'));

  const ranks = {};
  averages.forEach((entry, index) => {
    const previous = averages[index - 1];
    ranks[entry.student.id] = previous && Math.abs(previous.average - entry.average) < 0.0001
      ? ranks[previous.student.id]
      : index + 1;
  });

  const classAvg = averages.length
    ? averages.reduce((sum, entry) => sum + entry.average, 0) / averages.length
    : null;
  const best = averages.length ? averages[0] : null;
  const worst = averages.length ? averages[averages.length - 1] : null;

  return { studentStats, averages, ranks, classAvg, best, worst };
}
