/* Sélecteurs et calculs sur les élèves d'une année scolaire et d'une classe. */

export const UNASSIGNED_CLASS_ID = 7;

export function studentYear(student, data) {
  return student.school_year || data.activeYear;
}

export function classOf(student, data) {
  return data.classes.find((item) => Number(item.id) === Number(student.class_id));
}

export function classNameOf(student, data) {
  return classOf(student, data)?.name || 'Non affecté';
}

export function classNameById(id, data) {
  return data.classes.find((item) => Number(item.id) === Number(id))?.name || 'Non affecté';
}

export function yearStudentsOf(data) {
  return data.students.filter((student) => studentYear(student, data) === data.activeYear);
}

export function scopedStudentsOf(data) {
  const students = yearStudentsOf(data);
  if (data.classFilter === 'all') return students;
  return students.filter((student) => Number(student.class_id) === Number(data.classFilter));
}

/** Résumé d’un sous-ensemble à partir des statistiques déjà calculées pour l’année. */
export function summarizeStudents(stats, students) {
  const averages = students
    .map((student) => ({ student, average: stats.studentStats[student.id]?.average ?? null }))
    .filter((entry) => entry.average !== null)
    .sort((a, b) => b.average - a.average || a.student.name.localeCompare(b.student.name, 'fr'));
  const classAvg = averages.length
    ? averages.reduce((sum, entry) => sum + entry.average, 0) / averages.length
    : null;
  return {
    classAvg,
    best: averages[0] || null,
    worst: averages[averages.length - 1] || null,
  };
}

export function sexLabel(value) {
  if (value === 'F') return 'Fille';
  if (value === 'M') return 'Garçon';
  return '';
}
