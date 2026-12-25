/* Règles métier partagées entre l'interface et la persistance.
 *
 * Modules purs, sans IndexedDB ni DOM : l'interface les appelle pour guider
 * l'utilisateur et `db.js` les applique systématiquement avant toute écriture,
 * afin qu'aucun chemin (assistant, restauration, futur import) ne puisse créer
 * de données incohérentes. */

import {
  normalizeScale,
  normalizeSubject,
  normalizeSubjectKey,
  subjectsForClass,
} from '../subjects.js';
import { parseBirthdate } from './birthdate.js';
import { studentYear } from './school.js';

function activeYearOf(data) {
  return data.activeYear || data.settings?.activeSchoolYear || '';
}

function classExists(data, classId) {
  return (data.classes || []).some((klass) => Number(klass.id) === classId);
}

/** Valide et normalise une fiche élève (ajout, modification, changement de classe). */
export function validateStudent(data, input = {}, options = {}) {
  const excludeId = options.excludeId == null ? null : Number(options.excludeId);
  const name = String(input.name ?? '').trim();
  if (!name) throw new Error('Le nom de l’élève est requis.');
  if (name.length > 100) throw new Error('Le nom de l’élève est trop long (100 caractères maximum).');

  const classId = Number(input.class_id);
  if (!Number.isInteger(classId) || classId <= 0) {
    throw new Error('La classe de l’élève est requise.');
  }
  if (!classExists(data, classId)) {
    throw new Error('La classe de l’élève est introuvable.');
  }

  const defaultYear = options.defaultSchoolYear ?? activeYearOf(data);
  const schoolYear = String(input.school_year ?? defaultYear ?? '').trim();
  if (!schoolYear) throw new Error('L’année scolaire de l’élève est requise.');
  if (schoolYear.length > 9) throw new Error('L’année scolaire de l’élève est invalide.');

  let birthdate = '';
  if (input.birthdate != null && String(input.birthdate).trim()) {
    const parsed = parseBirthdate(input.birthdate);
    if (!parsed.ok) throw new Error(parsed.message);
    birthdate = parsed.iso || '';
  }

  const birthplace = String(input.birthplace ?? '').trim();
  if (birthplace.length > 100) {
    throw new Error('Le lieu de naissance est trop long (100 caractères maximum).');
  }

  const sex = ['M', 'F'].includes(input.sex) ? input.sex : '';
  const notes = String(input.notes ?? '').trim();
  if (notes.length > 500) {
    throw new Error('Les observations sont trop longues (500 caractères maximum).');
  }

  const context = { ...data, activeYear: activeYearOf(data) || schoolYear };
  const key = name.toLowerCase();
  const duplicate = (data.students || []).some((other) => (
    (excludeId == null || Number(other.id) !== excludeId)
    && Number(other.class_id) === classId
    && studentYear(other, context) === schoolYear
    && String(other.name ?? '').trim().toLowerCase() === key
  ));
  if (duplicate) throw new Error('Un élève de cette classe porte déjà ce nom.');

  return {
    name,
    class_id: classId,
    school_year: schoolYear,
    sex,
    birthdate,
    birthplace,
    notes,
  };
}

/** Valide et normalise une matière rattachée à une classe. */
export function validateSubject(data, input = {}, options = {}) {
  const excludeId = options.excludeId == null ? null : Number(options.excludeId);
  const name = String(input.name ?? '').trim();
  if (!name) throw new Error('Le nom de la matière est requis.');
  if (name.length > 100) {
    throw new Error('Le nom de la matière est trop long (100 caractères maximum).');
  }

  const classId = Number(input.class_id);
  if (!Number.isInteger(classId) || classId <= 0) {
    throw new Error('La classe de la matière est requise.');
  }
  if (!classExists(data, classId)) {
    throw new Error('La classe de la matière est introuvable.');
  }

  const scale = normalizeScale(input.scale);
  const rawCoefficient = input.coefficient;
  let coefficient;
  if (rawCoefficient === '' || rawCoefficient == null) {
    coefficient = scale / 10;
  } else {
    coefficient = Number(String(rawCoefficient).replace(',', '.'));
    if (!Number.isFinite(coefficient) || coefficient < 0 || coefficient > 100) {
      throw new Error('Le coefficient doit être compris entre 0 et 100.');
    }
  }

  const key = normalizeSubjectKey(name);
  const duplicate = (data.subjects || []).some((subject) => (
    (excludeId == null || Number(subject.id) !== excludeId)
    && Number(subject.class_id) === classId
    && normalizeSubjectKey(subject.name) === key
  ));
  if (duplicate) throw new Error('Une matière porte déjà ce nom dans cette classe.');

  if (excludeId != null) {
    const existing = (data.subjects || []).find((subject) => Number(subject.id) === excludeId);
    if (existing
      && classId !== Number(existing.class_id)
      && (data.grades || []).some((grade) => Number(grade.subject_id) === excludeId)) {
      throw new Error('Cette matière a déjà des notes : sa classe ne peut plus être changée.');
    }
  }

  return normalizeSubject({
    class_id: classId,
    name,
    scale,
    coefficient,
    counts: input.counts !== false,
    rounding: input.rounding,
  });
}

/** Valide une note : élève et matière existants, matière de la classe, barème respecté. */
export function validateGrade(data, input = {}) {
  const student = (data.students || []).find(
    (item) => Number(item.id) === Number(input.student_id),
  );
  if (!student) throw new Error('Élève introuvable.');
  const subject = (data.subjects || []).find(
    (item) => Number(item.id) === Number(input.subject_id),
  );
  if (!subject) throw new Error('Matière introuvable.');
  if (Number(subject.class_id) !== Number(student.class_id)) {
    throw new Error('Cette matière n’appartient pas à la classe de l’élève.');
  }

  const raw = input.value;
  if (raw === '' || raw == null) {
    throw new Error(`La note doit être comprise entre 0 et ${normalizeScale(subject.scale)}.`);
  }
  const value = Number(String(raw).replace(',', '.'));
  const max = normalizeScale(subject.scale);
  if (!Number.isFinite(value) || value < 0 || value > max) {
    throw new Error(`La note doit être comprise entre 0 et ${max}.`);
  }

  return {
    student_id: Number(student.id),
    subject_id: Number(subject.id),
    value,
  };
}

/**
 * Prépare le rattachement des notes d'un élève lors d'un changement de classe :
 * matière de même intitulé dans la classe d'arrivée (convertie si le barème
 * diffère), sinon matière à créer dans cette classe.
 */
export function planStudentClassChange(data, student, targetClassId) {
  const classId = Number(targetClassId);
  if (Number(student.class_id) === classId) return [];

  const sources = [...new Set(
    (data.grades || [])
      .filter((grade) => Number(grade.student_id) === Number(student.id))
      .map((grade) => Number(grade.subject_id)),
  )]
    .map((subjectId) => (data.subjects || []).find((subject) => Number(subject.id) === subjectId))
    .filter(Boolean);

  const targetByName = new Map(
    subjectsForClass(data, classId).map((subject) => [normalizeSubjectKey(subject.name), subject]),
  );
  const planned = new Map();
  return sources.map((source) => {
    const key = normalizeSubjectKey(source.name);
    let target = targetByName.get(key) || planned.get(key);
    let created = false;
    if (!target) {
      target = {
        ...source,
        id: null,
        class_id: classId,
        created: true,
      };
      planned.set(key, target);
      created = true;
    }
    return {
      source,
      target,
      created: created || !target.id,
      factor: normalizeScale(target.scale) / normalizeScale(source.scale),
    };
  });
}
