import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeScale,
  normalizeCoefficient,
  normalizeRounding,
  normalizeSubjectKey,
  scopeSubjects,
  subjectForColumn,
  roundSubjectAverage,
  weightedGeneralAverage,
} from '../../apps/offline/js/subjects.js';
import { compute } from '../../apps/offline/js/domain/grades.js';
import {
  scopedStudentsOf,
  studentYear,
  summarizeStudents,
  UNASSIGNED_CLASS_ID,
  yearStudentsOf,
} from '../../apps/offline/js/domain/school.js';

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
    ],
    students: [
      { id: 1, name: 'Alice', class_id: 1, school_year: '2026-2027', sex: 'F' },
      { id: 2, name: 'Brahim', class_id: 1, school_year: '2026-2027', sex: 'M' },
      { id: 3, name: 'Chloé', class_id: 2, school_year: '2026-2027', sex: 'F' },
      { id: 4, name: 'Ancien', class_id: 2, school_year: '2025-2026', sex: 'M' },
    ],
    grades: [
      { id: 1, student_id: 1, subject_id: 10, value: 8 },
      { id: 2, student_id: 1, subject_id: 11, value: 15 },
      { id: 3, student_id: 2, subject_id: 10, value: 5 },
      { id: 4, student_id: 2, subject_id: 11, value: 10 },
      { id: 5, student_id: 3, subject_id: 20, value: 7.3 },
    ],
  };
}

test('normalisation des matières', () => {
  assert.equal(normalizeScale('10'), 10);
  assert.equal(normalizeScale(15), 20);
  assert.equal(normalizeCoefficient('', 10), 1);
  assert.equal(normalizeCoefficient('', 20), 2);
  assert.equal(normalizeCoefficient(120, 20), 2);
  assert.equal(normalizeRounding(0.5), 0.5);
  assert.equal(normalizeRounding(3), 0);
  assert.equal(normalizeSubjectKey('  Français  '), 'francais');
});

test('arrondi par matière et moyenne générale pondérée sur 10', () => {
  assert.equal(roundSubjectAverage(7.3, { scale: 10, rounding: 0.5 }), 7.5);
  assert.equal(roundSubjectAverage(7.3, { scale: 10, rounding: 0 }), 7.3);
  assert.equal(roundSubjectAverage(25, { scale: 20, rounding: 0 }), 20);
  // Français 8/10 coef 1 + Maths 15/20 (=7,5/10) coef 2 => (8 + 15) / 3 = 7,67
  assert.equal(weightedGeneralAverage([
    { average: 8, scale: 10, coefficient: 1, counts: true },
    { average: 15, scale: 20, coefficient: 2, counts: true },
  ]), 7.67);
  // Matière hors moyenne ignorée
  assert.equal(weightedGeneralAverage([
    { average: 8, scale: 10, coefficient: 1, counts: true },
    { average: 2, scale: 10, coefficient: 1, counts: false },
  ]), 8);
  assert.equal(weightedGeneralAverage([]), null);
});

test('compute calcule les moyennes par matière, la moyenne générale et les rangs', () => {
  const state = sampleState();
  const stats = compute(state, yearStudentsOf(state));
  assert.equal(stats.studentStats[1].perSubject[10], 8);
  assert.equal(stats.studentStats[1].perSubject[11], 15);
  assert.equal(stats.studentStats[1].average, 7.67);
  assert.equal(stats.studentStats[2].average, 5);
  assert.equal(stats.studentStats[3].average, 7.5);
  assert.equal(stats.best.student.id, 1);
  assert.equal(stats.ranks[1], 1);
  assert.equal(stats.ranks[3], 2);
  assert.equal(stats.ranks[2], 3);
  assert.ok(Math.abs(stats.classAvg - 6.723333333333334) < 1e-9);
});

test('rangs ex æquo et matière hors moyenne', () => {
  const state = sampleState();
  state.grades = [
    { id: 1, student_id: 1, subject_id: 10, value: 8 },
    { id: 2, student_id: 2, subject_id: 10, value: 8 },
  ];
  const stats = compute(state, state.students.filter((student) => student.class_id === 1));
  assert.equal(stats.ranks[1], 1);
  assert.equal(stats.ranks[2], 1);

  state.subjects[0].counts = false;
  const excluded = compute(state, state.students.filter((student) => student.class_id === 1));
  assert.equal(excluded.studentStats[1].average, null);
  assert.equal(excluded.best, null);
});

test('filtres par année, classe et synthèse', () => {
  const state = sampleState();
  assert.equal(studentYear(state.students[3], state), '2025-2026');
  assert.deepEqual(yearStudentsOf(state).map((s) => s.id), [1, 2, 3]);
  state.classFilter = '2';
  assert.deepEqual(scopedStudentsOf(state).map((s) => s.id), [3]);
  const stats = compute(state, yearStudentsOf(state));
  const summary = summarizeStudents(stats, yearStudentsOf(state).filter((s) => s.class_id === 1));
  assert.equal(summary.best.student.id, 1);
  assert.equal(summary.classAvg, (7.67 + 5) / 2);
  assert.equal(UNASSIGNED_CLASS_ID, 7);
});

test('scopeSubjects regroupe les matières par intitulé pour toute l’école', () => {
  const state = sampleState();
  const columns = scopeSubjects(state, 'all');
  assert.deepEqual(columns.map((column) => column.name), ['Français', 'Mathématiques']);
  const maths = columns.find((column) => column.name === 'Mathématiques');
  const alice = state.students[0];
  const chloe = state.students[2];
  assert.equal(subjectForColumn(state, alice, maths).id, 11);
  assert.equal(subjectForColumn(state, chloe, maths).id, 20);
  assert.equal(scopeSubjects(state, 1).length, 2);
});
