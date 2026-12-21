/* Service d'export Excel de la sélection courante (classe ou toute l'école). */

import { exportResultsExcel } from '../exporters.js';
import { classNameById, scopedStudentsOf } from '../domain/school.js';
import { compute } from '../domain/grades.js';

export function buildExportState(state) {
  const scoped = scopedStudentsOf(state);
  if (!scoped.length) return null;
  const ids = new Set(scoped.map((student) => student.id));
  return {
    ...state,
    students: scoped,
    grades: state.grades.filter((grade) => ids.has(grade.student_id)),
    scopeLabel: state.classFilter === 'all' ? 'Toute l’école' : classNameById(state.classFilter, state),
  };
}

export async function exportScopedResults(state) {
  const exportState = buildExportState(state);
  if (!exportState) throw new Error('Aucun élève à exporter dans cette sélection.');
  return exportResultsExcel(exportState, compute(exportState, exportState.students));
}
