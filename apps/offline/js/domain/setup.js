/* Assistant de première configuration : planification pure des opérations.
 *
 * Aucune écriture ici : `planSetup` valide la saisie de l'assistant et décrit
 * les classes, matières et le premier élève à créer. L'application des
 * opérations IndexedDB est faite par `services/setup-service.js`. */

import { normalizeRounding, normalizeSubjectKey } from '../subjects.js';
import { parseBirthdate } from './birthdate.js';
import { UNASSIGNED_CLASS_ID } from './school.js';

export const DEFAULT_SETUP_SUBJECTS = [
  { name: 'Mathématiques', scale: 20, coefficient: 2 },
  { name: 'Français', scale: 10, coefficient: 1 },
  { name: 'Histoire-Géographie', scale: 20, coefficient: 2 },
];

/** Valide une année scolaire au format AAAA-AAAA (deux années consécutives). */
export function validateSetupYear(value) {
  const normalized = String(value ?? '').trim();
  const match = /^(\d{4})-(\d{4})$/.exec(normalized);
  if (!match) throw new Error('Année scolaire invalide : format attendu 2026-2027.');
  if (Number(match[2]) !== Number(match[1]) + 1) {
    throw new Error('L’année scolaire doit couvrir deux années consécutives.');
  }
  return normalized;
}

/** Normalise et valide les matières par défaut saisies dans l'assistant. */
export function normalizeSetupSubjects(rows = []) {
  if (!Array.isArray(rows)) throw new Error('Liste des matières invalide.');
  const seen = new Set();
  const subjects = [];
  rows.forEach((row, index) => {
    if (!row || row.enabled === false) return;
    const name = String(row.name ?? '').trim();
    if (!name) throw new Error(`Matière ${index + 1} : le nom est requis.`);
    if (name.length > 100) {
      throw new Error('Le nom d’une matière est trop long (100 caractères maximum).');
    }
    const key = normalizeSubjectKey(name);
    if (seen.has(key)) throw new Error(`La matière « ${name} » apparaît en double.`);
    seen.add(key);

    const scale = Number(row.scale);
    if (scale !== 10 && scale !== 20) {
      throw new Error(`Matière « ${name} » : le barème doit être sur 10 ou sur 20.`);
    }
    const rawCoefficient = row.coefficient;
    let coefficient;
    if (rawCoefficient === '' || rawCoefficient == null) {
      coefficient = scale / 10;
    } else {
      coefficient = Number(String(rawCoefficient).replace(',', '.'));
      if (!Number.isFinite(coefficient) || coefficient < 0 || coefficient > 100) {
        throw new Error(`Matière « ${name} » : le coefficient doit être compris entre 0 et 100.`);
      }
    }
    subjects.push({
      name,
      scale,
      coefficient,
      counts: row.counts !== false,
      rounding: normalizeRounding(row.rounding),
    });
  });
  return subjects;
}

function normalizeClassName(value) {
  const name = String(value ?? '').trim().replace(/\s+/g, ' ');
  if (!name) throw new Error('Le nom de la classe est requis.');
  if (name.length > 30) {
    throw new Error('Le nom de la classe est trop long (30 caractères maximum).');
  }
  return name;
}

/**
 * Construit le plan de configuration à partir de la saisie de l'assistant et
 * des données existantes. Lève une Error lisible en cas de saisie invalide.
 */
export function planSetup(input = {}, existing = {}) {
  const schoolYear = validateSetupYear(input.schoolYear);
  const existingClasses = Array.isArray(existing.classes) ? existing.classes : [];
  const selectable = existingClasses.filter((klass) => Number(klass.id) !== UNASSIGNED_CLASS_ID);
  const allStudents = Array.isArray(existing.students) ? existing.students : [];
  const requestedKeep = new Set(
    (Array.isArray(input.keepClassIds) ? input.keepClassIds : [])
      .map(Number)
      .filter((id) => selectable.some((klass) => Number(klass.id) === id)),
  );
  const hasStudents = (classId) => allStudents.some(
    (student) => Number(student.class_id) === Number(classId),
  );
  // Une classe qui contient déjà des élèves n'est jamais supprimée par l'assistant.
  const keepClasses = selectable.filter((klass) => (
    requestedKeep.has(Number(klass.id)) || hasStudents(klass.id)
  ));
  const keepIds = new Set(keepClasses.map((klass) => Number(klass.id)));
  const deleteClassIds = selectable
    .filter((klass) => !keepIds.has(Number(klass.id)))
    .map((klass) => Number(klass.id));

  const keptNames = keepClasses.map((klass) => String(klass.name));
  const seenClassNames = new Set(keptNames.map((name) => name.trim().toLowerCase()));
  const newClassNames = [];
  for (const raw of Array.isArray(input.newClassNames) ? input.newClassNames : []) {
    const name = normalizeClassName(raw);
    const key = name.toLowerCase();
    if (seenClassNames.has(key)) throw new Error(`La classe « ${name} » existe déjà.`);
    seenClassNames.add(key);
    newClassNames.push(name);
  }

  const targetClassNames = [...keptNames, ...newClassNames];
  if (!targetClassNames.length) {
    throw new Error('Sélectionnez ou créez au moins une classe.');
  }

  const subjects = normalizeSetupSubjects(input.subjects || []);

  let student = null;
  const rawStudent = input.student;
  if (rawStudent && String(rawStudent.name ?? '').trim()) {
    const name = String(rawStudent.name).trim();
    if (name.length > 100) {
      throw new Error('Le nom de l’élève est trop long (100 caractères maximum).');
    }
    const className = String(rawStudent.className ?? '').trim();
    if (!className) throw new Error('Choisissez la classe du premier élève.');
    const matched = targetClassNames.find(
      (candidate) => candidate.toLowerCase() === className.toLowerCase(),
    );
    if (!matched) throw new Error(`La classe « ${className} » du premier élève est introuvable.`);
    let birthdate = '';
    if (rawStudent.birthdate) {
      const parsed = parseBirthdate(rawStudent.birthdate);
      if (!parsed.ok) throw new Error(parsed.message);
      birthdate = parsed.iso || '';
    }
    let birthplace = String(rawStudent.birthplace ?? '').trim();
    if (birthplace.length > 100) {
      throw new Error('Le lieu de naissance est trop long (100 caractères maximum).');
    }
    student = {
      name,
      className: matched,
      sex: ['M', 'F'].includes(rawStudent.sex) ? rawStudent.sex : '',
      birthdate,
      birthplace,
      notes: String(rawStudent.notes ?? '').trim().slice(0, 500),
    };
  }

  return {
    schoolYear,
    newYear: !(existing.settings?.schoolYears || []).includes(schoolYear),
    keepClassIds: keepClasses.map((klass) => Number(klass.id)),
    deleteClassIds,
    newClassNames,
    targetClassNames,
    subjects,
    student,
  };
}
