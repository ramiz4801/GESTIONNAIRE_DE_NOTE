import { normalizeScale, normalizeCoefficient, normalizeRounding } from './subjects.js';

const DB_NAME = 'gestionnaire-notes-offline';
const DB_VERSION = 3;

export { normalizeScale };

export const UNASSIGNED_CLASS_ID = 7;

export const DEFAULT_CLASSES = [
  { id: 1, name: 'CP1', order: 1 },
  { id: 2, name: 'CP2', order: 2 },
  { id: 3, name: 'CE1', order: 3 },
  { id: 4, name: 'CE2', order: 4 },
  { id: 5, name: 'CM1', order: 5 },
  { id: 6, name: 'CM2', order: 6 },
  { id: UNASSIGNED_CLASS_ID, name: 'Non affecté', order: 99 },
];

/** Année scolaire en cours : de septembre à août. */
export function currentSchoolYear(date = new Date()) {
  const year = date.getFullYear();
  const start = date.getMonth() >= 8 ? year : year - 1;
  return `${start}-${start + 1}`;
}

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

export async function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (event) => {
      const db = req.result;
      const tx = req.transaction;
      const existing = event.oldVersion > 0;
      let studentStore;

      if (!db.objectStoreNames.contains('students')) {
        studentStore = db.createObjectStore('students', { keyPath: 'id', autoIncrement: true });
        studentStore.createIndex('name', 'name', { unique: false });
      } else {
        studentStore = tx.objectStore('students');
      }
      if (!studentStore.indexNames.contains('class_id')) {
        studentStore.createIndex('class_id', 'class_id', { unique: false });
      }
      if (!studentStore.indexNames.contains('school_year')) {
        studentStore.createIndex('school_year', 'school_year', { unique: false });
      }
      if (!studentStore.indexNames.contains('class_year')) {
        studentStore.createIndex('class_year', ['class_id', 'school_year'], { unique: false });
      }

      if (!db.objectStoreNames.contains('subjects')) {
        const s = db.createObjectStore('subjects', { keyPath: 'id', autoIncrement: true });
        s.createIndex('name', 'name', { unique: false });
      }
      if (!db.objectStoreNames.contains('grades')) {
        const s = db.createObjectStore('grades', { keyPath: 'id', autoIncrement: true });
        s.createIndex('student_id', 'student_id');
        s.createIndex('subject_id', 'subject_id');
        s.createIndex('student_subject', ['student_id', 'subject_id']);
      }

      // Réglages des matières par classe (barème, coefficient, arrondi…).
      if (!db.objectStoreNames.contains('class_subjects')) {
        const s = db.createObjectStore('class_subjects', { keyPath: 'id', autoIncrement: true });
        s.createIndex('class_id', 'class_id');
        s.createIndex('subject_id', 'subject_id');
        s.createIndex('class_subject', ['class_id', 'subject_id']);
      }

      if (!db.objectStoreNames.contains('classes')) {
        const classStore = db.createObjectStore('classes', { keyPath: 'id', autoIncrement: true });
        classStore.createIndex('name', 'name', { unique: true });
        for (const item of DEFAULT_CLASSES) classStore.add(item);
      }

      if (!db.objectStoreNames.contains('settings')) {
        db.createObjectStore('settings', { keyPath: 'key' });
      }

      if (!existing || event.oldVersion < 2) {
        const year = currentSchoolYear();
        const settings = tx.objectStore('settings');
        settings.put({ key: 'activeSchoolYear', value: year });
        settings.put({ key: 'schoolYears', value: [year] });

        // Les élèves créés avant les classes restent visibles et modifiables.
        const cursorReq = studentStore.openCursor();
        cursorReq.onsuccess = () => {
          const cursor = cursorReq.result;
          if (!cursor) return;
          const student = cursor.value;
          cursor.update({
            ...student,
            class_id: student.class_id ?? UNASSIGNED_CLASS_ID,
            school_year: student.school_year || year,
            sex: student.sex || '',
            birthdate: student.birthdate || '',
            notes: student.notes || '',
          });
          cursor.continue();
        };
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function all(db, store) {
  return reqp(db.transaction(store).objectStore(store).getAll());
}

export async function getAllData(db) {
  const [students, subjects, grades, classes, classSubjects, settingsRows] = await Promise.all([
    all(db, 'students'),
    all(db, 'subjects'),
    all(db, 'grades'),
    all(db, 'classes'),
    all(db, 'class_subjects'),
    all(db, 'settings'),
  ]);
  students.sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  subjects.sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  classes.sort((a, b) => (a.order ?? 999) - (b.order ?? 999) || a.name.localeCompare(b.name, 'fr'));
  const settings = Object.fromEntries(settingsRows.map((row) => [row.key, row.value]));
  return { students, subjects, grades, classes, classSubjects, settings };
}

/** Garantit une année active et une liste d’années cohérente. */
export async function ensureSchoolSettings(db) {
  const tx = db.transaction('settings', 'readwrite');
  const store = tx.objectStore('settings');
  const rows = await reqp(store.getAll());
  const settings = Object.fromEntries(rows.map((row) => [row.key, row.value]));
  const fallback = currentSchoolYear();
  let years = Array.isArray(settings.schoolYears) ? settings.schoolYears.filter(Boolean) : [];
  if (!years.length) years = [fallback];
  years = [...new Set(years)].sort();
  let active = years.includes(settings.activeSchoolYear) ? settings.activeSchoolYear : years[years.length - 1];
  if (!active) active = fallback;
  if (!years.includes(active)) years.push(active);
  const changed = active !== settings.activeSchoolYear
    || years.length !== (settings.schoolYears || []).length
    || years.some((year) => !(settings.schoolYears || []).includes(year));
  if (changed) {
    store.put({ key: 'activeSchoolYear', value: active });
    store.put({ key: 'schoolYears', value: years });
  }
  await txDone(tx);
  return { schoolYears: years, activeSchoolYear: active };
}

export async function setActiveSchoolYear(db, year) {
  const tx = db.transaction('settings', 'readwrite');
  tx.objectStore('settings').put({ key: 'activeSchoolYear', value: String(year) });
  await txDone(tx);
}

export async function addSchoolYear(db, year) {
  const normalized = String(year || '').trim();
  if (!/^\d{4}-\d{4}$/.test(normalized)) {
    throw new Error('Format attendu : 2026-2027.');
  }
  const [start, end] = normalized.split('-').map(Number);
  if (end !== start + 1) {
    throw new Error('L’année doit couvrir deux années consécutives.');
  }
  const tx = db.transaction('settings', 'readwrite');
  const store = tx.objectStore('settings');
  const rows = await reqp(store.getAll());
  const settings = Object.fromEntries(rows.map((row) => [row.key, row.value]));
  const years = Array.isArray(settings.schoolYears) ? [...settings.schoolYears] : [];
  if (!years.includes(normalized)) years.push(normalized);
  years.sort();
  store.put({ key: 'schoolYears', value: years });
  store.put({ key: 'activeSchoolYear', value: normalized });
  await txDone(tx);
  return normalized;
}

export async function deleteSchoolYear(db, year) {
  const target = String(year);
  const tx = db.transaction(['settings', 'students'], 'readwrite');
  const settingsStore = tx.objectStore('settings');
  const count = await reqp(
    tx.objectStore('students').index('school_year').count(IDBKeyRange.only(target)),
  );
  if (count > 0) {
    throw new Error('Cette année contient encore des élèves.');
  }
  const rows = await reqp(settingsStore.getAll());
  const settings = Object.fromEntries(rows.map((row) => [row.key, row.value]));
  let years = (Array.isArray(settings.schoolYears) ? settings.schoolYears : []).filter((item) => item !== target);
  if (!years.length) {
    throw new Error('Conservez au moins une année scolaire.');
  }
  let active = settings.activeSchoolYear;
  if (active === target) active = years[years.length - 1];
  settingsStore.put({ key: 'schoolYears', value: years });
  settingsStore.put({ key: 'activeSchoolYear', value: active });
  await txDone(tx);
  return active;
}

export async function addStudent(db, student) {
  const record = {
    name: String(student.name || '').trim(),
    class_id: Number(student.class_id),
    school_year: student.school_year || currentSchoolYear(),
    sex: ['M', 'F'].includes(student.sex) ? student.sex : '',
    birthdate: student.birthdate || '',
    notes: String(student.notes || '').trim(),
    created_at: new Date().toISOString(),
  };
  if (!record.name) throw new Error('Le nom de l’élève est requis.');
  if (!record.class_id) throw new Error('La classe de l’élève est requise.');
  const tx = db.transaction('students', 'readwrite');
  tx.objectStore('students').add(record);
  await txDone(tx);
}

export async function addSubject(db, name, scale = 20) {
  const tx = db.transaction('subjects', 'readwrite');
  tx.objectStore('subjects').add({ name: name.trim(), scale: normalizeScale(scale) });
  await txDone(tx);
}

export async function updateStudent(db, id, data) {
  const tx = db.transaction('students', 'readwrite');
  const store = tx.objectStore('students');
  const student = await reqp(store.get(Number(id)));
  if (!student) {
    await txDone(tx);
    return;
  }
  const next = { ...student };
  if ('name' in data) next.name = String(data.name || '').trim();
  if ('class_id' in data) next.class_id = Number(data.class_id);
  if ('school_year' in data) next.school_year = data.school_year;
  if ('sex' in data) next.sex = ['M', 'F'].includes(data.sex) ? data.sex : '';
  if ('birthdate' in data) next.birthdate = data.birthdate || '';
  if ('notes' in data) next.notes = String(data.notes || '').trim();
  if (!next.name) throw new Error('Le nom de l’élève est requis.');
  if (!next.class_id) throw new Error('La classe de l’élève est requise.');
  store.put(next);
  await txDone(tx);
}

export async function updateSubjectName(db, id, name) {
  const tx = db.transaction('subjects', 'readwrite');
  const store = tx.objectStore('subjects');
  const subject = await reqp(store.get(Number(id)));
  if (subject) store.put({ ...subject, name: name.trim() });
  await txDone(tx);
}

export async function updateGrade(db, id, value) {
  const tx = db.transaction('grades', 'readwrite');
  const store = tx.objectStore('grades');
  const grade = await reqp(store.get(Number(id)));
  if (grade) store.put({ ...grade, value: Number(value) });
  await txDone(tx);
}

export async function deleteGrade(db, id) {
  const tx = db.transaction('grades', 'readwrite');
  tx.objectStore('grades').delete(Number(id));
  await txDone(tx);
}

export async function updateSubjectScale(db, id, scale) {
  const tx = db.transaction('subjects', 'readwrite');
  const store = tx.objectStore('subjects');
  const subject = await reqp(store.get(Number(id)));
  if (subject) store.put({ ...subject, scale: normalizeScale(scale) });
  await txDone(tx);
}

/* --------------------------------- Classes --------------------------------- */

export async function addClass(db, name) {
  const normalized = String(name || '').trim();
  if (!normalized) throw new Error('Le nom de la classe est requis.');
  if (normalized.length > 30) throw new Error('Le nom de la classe est trop long (30 caractères maximum).');
  const tx = db.transaction('classes', 'readwrite');
  const store = tx.objectStore('classes');
  const classes = await reqp(store.getAll());
  if (classes.some((item) => item.name.trim().toLowerCase() === normalized.toLowerCase())) {
    throw new Error('Cette classe existe déjà.');
  }
  const order = classes
    .filter((item) => item.id !== UNASSIGNED_CLASS_ID)
    .reduce((max, item) => Math.max(max, Number(item.order) || 0), 0) + 1;
  store.add({ name: normalized, order: Math.min(order, 98) });
  await txDone(tx);
}

export async function renameClass(db, id, name) {
  const normalized = String(name || '').trim();
  if (!normalized) throw new Error('Le nom de la classe est requis.');
  if (normalized.length > 30) throw new Error('Le nom de la classe est trop long (30 caractères maximum).');
  const tx = db.transaction('classes', 'readwrite');
  const store = tx.objectStore('classes');
  const classes = await reqp(store.getAll());
  if (classes.some((item) => item.id !== Number(id)
    && item.name.trim().toLowerCase() === normalized.toLowerCase())) {
    throw new Error('Cette classe existe déjà.');
  }
  const target = classes.find((item) => item.id === Number(id));
  if (target) store.put({ ...target, name: normalized });
  await txDone(tx);
}

export async function deleteClass(db, id) {
  const tx = db.transaction(['classes', 'students', 'class_subjects'], 'readwrite');
  const count = await reqp(
    tx.objectStore('students').index('class_id').count(IDBKeyRange.only(Number(id))),
  );
  if (count > 0) {
    throw new Error('Cette classe contient encore des élèves.');
  }
  tx.objectStore('classes').delete(Number(id));
  const configStore = tx.objectStore('class_subjects');
  const configReq = configStore.index('class_id').openCursor(IDBKeyRange.only(Number(id)));
  configReq.onsuccess = () => {
    const cursor = configReq.result;
    if (cursor) { cursor.delete(); cursor.continue(); }
  };
  await txDone(tx);
}

/** Attribue un barème aux matières créées avant l’arrivée du barème par matière. */
export async function ensureSubjectScales(db, fallbackScale = 20) {
  const tx = db.transaction('subjects', 'readwrite');
  const store = tx.objectStore('subjects');
  const subjects = await reqp(store.getAll());
  let updated = 0;
  for (const subject of subjects) {
    if (subject.scale === 10 || subject.scale === 20) continue;
    store.put({ ...subject, scale: normalizeScale(fallbackScale) });
    updated += 1;
  }
  await txDone(tx);
  return updated;
}

/** Convertit uniquement les notes d’une matière (ex. 15/20 → 7,5/10). */
export async function convertSubjectGrades(db, subjectId, factor) {
  const tx = db.transaction('grades', 'readwrite');
  const store = tx.objectStore('grades');
  const idx = store.index('subject_id');
  const req = idx.openCursor(IDBKeyRange.only(Number(subjectId)));
  req.onsuccess = () => {
    const cursor = req.result;
    if (!cursor) return;
    const grade = cursor.value;
    const converted = Math.round(Number(grade.value) * factor * 100) / 100;
    cursor.update({ ...grade, value: converted });
    cursor.continue();
  };
  await txDone(tx);
}

export async function addGrade(db, { student_id, subject_id, value }) {
  const tx = db.transaction('grades', 'readwrite');
  tx.objectStore('grades').add({
    student_id: Number(student_id),
    subject_id: Number(subject_id),
    value: Number(value),
    created_at: new Date().toISOString(),
  });
  await txDone(tx);
}

export async function deleteStudent(db, id) {
  const tx = db.transaction(['students', 'grades'], 'readwrite');
  tx.objectStore('students').delete(Number(id));
  const gStore = tx.objectStore('grades');
  const idx = gStore.index('student_id');
  const req = idx.openCursor(IDBKeyRange.only(Number(id)));
  req.onsuccess = () => { const c = req.result; if (c) { c.delete(); c.continue(); } };
  await txDone(tx);
}

export async function deleteSubject(db, id) {
  const tx = db.transaction(['subjects', 'grades', 'class_subjects'], 'readwrite');
  tx.objectStore('subjects').delete(Number(id));
  const gStore = tx.objectStore('grades');
  const idx = gStore.index('subject_id');
  const req = idx.openCursor(IDBKeyRange.only(Number(id)));
  req.onsuccess = () => { const c = req.result; if (c) { c.delete(); c.continue(); } };
  const cStore = tx.objectStore('class_subjects');
  const cIdx = cStore.index('subject_id');
  const cReq = cIdx.openCursor(IDBKeyRange.only(Number(id)));
  cReq.onsuccess = () => { const c = cReq.result; if (c) { c.delete(); c.continue(); } };
  await txDone(tx);
}

/** Enregistre les réglages d'une matière pour une classe (création ou mise à jour). */
export async function saveClassSubject(db, classId, subjectId, values = {}) {
  if (values.coefficient != null
    && (!Number.isFinite(Number(values.coefficient)) || Number(values.coefficient) < 0 || Number(values.coefficient) > 100)) {
    throw new Error('Le coefficient doit être compris entre 0 et 100.');
  }
  const tx = db.transaction('class_subjects', 'readwrite');
  const store = tx.objectStore('class_subjects');
  const rows = await reqp(store.getAll());
  const existing = rows.find((row) => (
    Number(row.class_id) === Number(classId) && Number(row.subject_id) === Number(subjectId)
  ));
  const scale = normalizeScale(values.scale ?? existing?.scale);
  const rawCoefficient = values.coefficient ?? existing?.coefficient;
  const coefficient = normalizeCoefficient(rawCoefficient, scale);
  const record = {
    class_id: Number(classId),
    subject_id: Number(subjectId),
    name: String(values.name ?? existing?.name ?? '').trim().slice(0, 100),
    scale,
    coefficient,
    active: 'active' in values ? values.active !== false : existing?.active !== false,
    counts: 'counts' in values ? values.counts !== false : existing?.counts !== false,
    rounding: normalizeRounding(values.rounding ?? existing?.rounding),
  };
  if (existing) store.put({ ...existing, ...record });
  else store.add(record);
  await txDone(tx);
}

/** Supprime la configuration d'une classe : retour aux valeurs par défaut. */
export async function resetClassSubject(db, classId, subjectId) {
  const tx = db.transaction('class_subjects', 'readwrite');
  const store = tx.objectStore('class_subjects');
  const rows = await reqp(store.getAll());
  const existing = rows.find((row) => (
    Number(row.class_id) === Number(classId) && Number(row.subject_id) === Number(subjectId)
  ));
  if (existing) store.delete(existing.id);
  await txDone(tx);
}

/** Convertit les notes d'une matière pour les seuls élèves d'une classe. */
export async function convertClassSubjectGrades(db, classId, subjectId, factor) {
  const tx = db.transaction(['grades', 'students'], 'readwrite');
  const students = await reqp(
    tx.objectStore('students').index('class_id').getAll(IDBKeyRange.only(Number(classId))),
  );
  const studentIds = new Set(students.map((student) => Number(student.id)));
  const store = tx.objectStore('grades');
  const req = store.index('subject_id').openCursor(IDBKeyRange.only(Number(subjectId)));
  req.onsuccess = () => {
    const cursor = req.result;
    if (!cursor) return;
    if (studentIds.has(Number(cursor.value.student_id))) {
      const converted = Math.round(Number(cursor.value.value) * factor * 100) / 100;
      cursor.update({ ...cursor.value, value: converted });
    }
    cursor.continue();
  };
  await txDone(tx);
}

/** Convertit les notes d'une matière pour un seul élève (changement de classe). */
export async function convertStudentGrades(db, studentId, subjectId, factor) {
  const tx = db.transaction('grades', 'readwrite');
  const store = tx.objectStore('grades');
  const req = store.index('student_id').openCursor(IDBKeyRange.only(Number(studentId)));
  req.onsuccess = () => {
    const cursor = req.result;
    if (!cursor) return;
    if (Number(cursor.value.subject_id) === Number(subjectId)) {
      const converted = Math.round(Number(cursor.value.value) * factor * 100) / 100;
      cursor.update({ ...cursor.value, value: converted });
    }
    cursor.continue();
  };
  await txDone(tx);
}

export async function convertAllGrades(db, factor) {
  const tx = db.transaction('grades', 'readwrite');
  const store = tx.objectStore('grades');
  const req = store.openCursor();
  req.onsuccess = () => {
    const cursor = req.result;
    if (!cursor) return;
    const grade = cursor.value;
    const converted = Math.round(Number(grade.value) * factor * 100) / 100;
    cursor.update({ ...grade, value: converted });
    cursor.continue();
  };
  await txDone(tx);
}

/** Vide les élèves, matières, notes et réglages par classe, mais conserve classes et années. */
export async function clearAll(db) {
  const tx = db.transaction(['students', 'subjects', 'grades', 'class_subjects'], 'readwrite');
  tx.objectStore('students').clear();
  tx.objectStore('subjects').clear();
  tx.objectStore('grades').clear();
  tx.objectStore('class_subjects').clear();
  await txDone(tx);
}
