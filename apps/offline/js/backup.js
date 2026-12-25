/* Sauvegarde et restauration des données locales au format JSON.
 * Le format étend le contrat partagé `shared/schema/data.schema.json`
 * (students, subjects, grades + classes et settings propres au hors-ligne). */

import { normalizeRounding, normalizeScale, normalizeSubject } from './subjects.js';
import { parseBirthdate } from './domain/birthdate.js';

export const BACKUP_SCHEMA_VERSION = 1;
export const BACKUP_KIND = 'gestionnaire-notes-offline-backup';

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function positiveId(value, label) {
  const id = Number(value);
  assert(Number.isInteger(id) && id > 0, `${label} : identifiant invalide.`);
  return id;
}

function optionalString(value, maxLength = 500) {
  if (value == null) return '';
  const text = String(value).trim();
  return text.slice(0, maxLength);
}

function normalizeSettings(settings) {
  const source = isPlainObject(settings) ? settings : {};
  const years = Array.isArray(source.schoolYears)
    ? [...new Set(source.schoolYears.map((year) => String(year || '').trim()).filter(Boolean))]
    : [];
  for (const year of years) {
    assert(/^\d{4}-\d{4}$/.test(year), `Année scolaire invalide : ${year}.`);
    const [start, end] = year.split('-').map(Number);
    assert(end === start + 1, `L’année ${year} doit couvrir deux années consécutives.`);
  }
  years.sort();
  const activeSchoolYear = String(source.activeSchoolYear || '').trim();
  assert(
    !activeSchoolYear || /^\d{4}-\d{4}$/.test(activeSchoolYear),
    'Année scolaire active invalide.',
  );
  if (activeSchoolYear && !years.includes(activeSchoolYear)) years.push(activeSchoolYear);
  return { schoolYears: years.sort(), activeSchoolYear: activeSchoolYear || years[years.length - 1] || '' };
}

/** Construit un objet de sauvegarde à partir des données lues dans IndexedDB. */
export function createBackup(data, meta = {}) {
  return {
    schemaVersion: BACKUP_SCHEMA_VERSION,
    kind: BACKUP_KIND,
    exportedAt: new Date().toISOString(),
    appVersion: meta.version ? String(meta.version) : '',
    data: {
      students: (data.students || []).map((student) => ({ ...student })),
      subjects: (data.subjects || []).map((subject) => ({ ...subject })),
      grades: (data.grades || []).map((grade) => ({ ...grade })),
      classes: (data.classes || []).map((klass) => ({ ...klass })),
      settings: normalizeSettings(data.settings),
    },
  };
}

export function serializeBackup(data, meta = {}) {
  return JSON.stringify(createBackup(data, meta), null, 2);
}

/** Valide et normalise une sauvegarde. Lève une Error lisible en cas de fichier invalide. */
export function validateBackup(payload) {
  assert(isPlainObject(payload), 'Sauvegarde invalide : objet JSON attendu.');
  assert(payload.schemaVersion === BACKUP_SCHEMA_VERSION, 'Version de sauvegarde non prise en charge.');
  assert(isPlainObject(payload.data), 'Sauvegarde invalide : bloc « data » manquant.');
  const data = payload.data;
  const studentsRaw = data.students;
  const subjectsRaw = data.subjects;
  const gradesRaw = data.grades;
  const classesRaw = data.classes;
  assert(Array.isArray(studentsRaw), 'Sauvegarde invalide : liste des élèves manquante.');
  assert(Array.isArray(subjectsRaw), 'Sauvegarde invalide : liste des matières manquante.');
  assert(Array.isArray(gradesRaw), 'Sauvegarde invalide : liste des notes manquante.');
  assert(Array.isArray(classesRaw) && classesRaw.length > 0, 'Sauvegarde invalide : liste des classes manquante.');

  const classIds = new Set();
  const classes = classesRaw.map((klass) => {
    assert(isPlainObject(klass), 'Classe invalide dans la sauvegarde.');
    const id = positiveId(klass.id, 'Classe');
    assert(!classIds.has(id), `Classe en double : ${id}.`);
    classIds.add(id);
    const name = optionalString(klass.name, 30);
    assert(name, `Classe ${id} : nom manquant.`);
    return { id, name, order: Number.isFinite(Number(klass.order)) ? Number(klass.order) : 999 };
  });

  const studentIds = new Set();
  const students = studentsRaw.map((student) => {
    assert(isPlainObject(student), 'Élève invalide dans la sauvegarde.');
    const id = positiveId(student.id, 'Élève');
    assert(!studentIds.has(id), `Élève en double : ${id}.`);
    studentIds.add(id);
    const name = optionalString(student.name, 100);
    assert(name, `Élève ${id} : nom manquant.`);
    const classId = positiveId(student.class_id, 'Élève');
    assert(classIds.has(classId), `Élève ${name} : classe ${classId} introuvable.`);
    const sex = ['M', 'F'].includes(student.sex) ? student.sex : '';
    let birthdate = '';
    if (student.birthdate) {
      const parsed = parseBirthdate(student.birthdate);
      assert(parsed.ok && parsed.iso, `Élève ${name} : date de naissance invalide.`);
      birthdate = parsed.iso;
    }
    return {
      id,
      name,
      class_id: classId,
      school_year: optionalString(student.school_year, 9),
      sex,
      birthdate,
      birthplace: optionalString(student.birthplace, 100),
      notes: optionalString(student.notes, 500),
      ...(student.created_at ? { created_at: String(student.created_at) } : {}),
    };
  });

  const subjectIds = new Set();
  const subjectScales = new Map();
  const subjects = subjectsRaw.map((subject) => {
    assert(isPlainObject(subject), 'Matière invalide dans la sauvegarde.');
    const id = positiveId(subject.id, 'Matière');
    assert(!subjectIds.has(id), `Matière en double : ${id}.`);
    subjectIds.add(id);
    const name = optionalString(subject.name, 100);
    assert(name, `Matière ${id} : nom manquant.`);
    const classId = positiveId(subject.class_id, 'Matière');
    assert(classIds.has(classId), `Matière ${name} : classe ${classId} introuvable.`);
    const scale = normalizeScale(subject.scale);
    const coefficient = Number(subject.coefficient);
    assert(
      Number.isFinite(coefficient) && coefficient >= 0 && coefficient <= 100,
      `Matière ${name} : coefficient invalide.`,
    );
    const rounding = normalizeRounding(subject.rounding);
    subjectScales.set(id, scale);
    return {
      id,
      ...normalizeSubject({
        class_id: classId,
        name,
        scale,
        coefficient,
        counts: subject.counts !== false,
        rounding,
      }),
      ...(subject.created_at ? { created_at: String(subject.created_at) } : {}),
      ...(subject.updated_at ? { updated_at: String(subject.updated_at) } : {}),
    };
  });

  const gradeIds = new Set();
  const grades = gradesRaw.map((grade) => {
    assert(isPlainObject(grade), 'Note invalide dans la sauvegarde.');
    const id = positiveId(grade.id, 'Note');
    assert(!gradeIds.has(id), `Note en double : ${id}.`);
    gradeIds.add(id);
    const studentId = positiveId(grade.student_id, 'Note');
    const subjectId = positiveId(grade.subject_id, 'Note');
    assert(studentIds.has(studentId), `Note ${id} : élève ${studentId} introuvable.`);
    assert(subjectIds.has(subjectId), `Note ${id} : matière ${subjectId} introuvable.`);
    const value = Number(grade.value);
    const max = subjectScales.get(subjectId);
    assert(
      Number.isFinite(value) && value >= 0 && value <= max,
      `Note ${id} : valeur invalide (0 à ${max} attendu).`,
    );
    return {
      id,
      student_id: studentId,
      subject_id: subjectId,
      value,
      ...(grade.created_at ? { created_at: String(grade.created_at) } : {}),
    };
  });

  const settings = normalizeSettings(data.settings);
  return {
    schemaVersion: BACKUP_SCHEMA_VERSION,
    kind: BACKUP_KIND,
    exportedAt: payload.exportedAt ? String(payload.exportedAt) : '',
    appVersion: payload.appVersion ? String(payload.appVersion) : '',
    data: { students, subjects, grades, classes, settings },
  };
}

export function parseBackup(text) {
  let payload;
  try {
    payload = JSON.parse(String(text || ''));
  } catch (_) {
    throw new Error('Fichier de sauvegarde illisible : JSON invalide.');
  }
  return validateBackup(payload);
}
