import {
  normalizeScale,
  normalizeRounding,
  normalizeSubject,
} from './subjects.js';
import { UNASSIGNED_CLASS_ID } from './domain/school.js';
import { validateStudent, validateSubject, validateGrade } from './domain/validation.js';

const DB_NAME = 'gestionnaire-notes-offline';
const DB_VERSION = 5;
const SUBJECTS_MIGRATION_KEY = 'subjectsPerClassMigrated';

export { normalizeScale, UNASSIGNED_CLASS_ID };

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

/**
 * Migration du catalogue commun (v3) vers des matières rattachées à une classe.
 * Chaque ancienne matière est dupliquée dans les classes où elle était suivie.
 * Les notes sont ensuite rattachées à la matière de la classe de l'élève.
 */
async function migrateSubjectsPerClass(db) {
  const stores = ['subjects', 'class_subjects', 'grades', 'students', 'classes', 'settings'];
  if (!stores.every((name) => db.objectStoreNames.contains(name))) return false;

  const tx = db.transaction(stores, 'readwrite');
  const settings = tx.objectStore('settings');
  const migrated = await reqp(settings.get(SUBJECTS_MIGRATION_KEY));
  if (migrated?.value) {
    await txDone(tx);
    return false;
  }

  const [subjects, configs, grades, students, classes] = await Promise.all([
    reqp(tx.objectStore('subjects').getAll()),
    reqp(tx.objectStore('class_subjects').getAll()),
    reqp(tx.objectStore('grades').getAll()),
    reqp(tx.objectStore('students').getAll()),
    reqp(tx.objectStore('classes').getAll()),
  ]);

  const needsMigration = subjects.some((subject) => !subject.class_id);
  if (!needsMigration) {
    tx.objectStore('class_subjects').clear();
    settings.put({ key: SUBJECTS_MIGRATION_KEY, value: true });
    await txDone(tx);
    return false;
  }

  const classIds = classes.map((klass) => Number(klass.id)).filter(Boolean);
  if (!classIds.length) classIds.push(UNASSIGNED_CLASS_ID);
  const studentClass = new Map(
    students.map((student) => [Number(student.id), Number(student.class_id || UNASSIGNED_CLASS_ID)]),
  );
  const gradeCounts = new Map();
  for (const grade of grades) {
    const classId = studentClass.get(Number(grade.student_id)) ?? UNASSIGNED_CLASS_ID;
    const key = `${Number(grade.subject_id)}|${classId}`;
    gradeCounts.set(key, (gradeCounts.get(key) || 0) + 1);
  }

  const plans = [];
  for (const subject of subjects) {
    const subjectId = Number(subject.id);
    for (const classId of classIds) {
      const config = configs.find((row) => (
        Number(row.subject_id) === subjectId && Number(row.class_id) === classId
      ));
      const hasGrades = gradeCounts.has(`${subjectId}|${classId}`);
      // Une matière explicitement non suivie n'est recréée que si des notes existent.
      if (config && config.active === false && !hasGrades) continue;
      plans.push({
        subjectId,
        classId,
        record: normalizeSubject({
          class_id: classId,
          name: config?.name || subject.name,
          scale: config?.scale ?? subject.scale,
          coefficient: config?.coefficient,
          counts: config && config.active === false ? false : config?.counts !== false,
          rounding: config?.rounding,
        }),
      });
    }
  }

  const subjectStore = tx.objectStore('subjects');
  subjectStore.clear();
  const mapping = new Map();
  for (const plan of plans) {
    const newId = await reqp(subjectStore.add({
      ...plan.record,
      created_at: new Date().toISOString(),
    }));
    mapping.set(`${plan.subjectId}|${plan.classId}`, newId);
  }

  const gradeStore = tx.objectStore('grades');
  for (const grade of grades) {
    const classId = studentClass.get(Number(grade.student_id)) ?? UNASSIGNED_CLASS_ID;
    const newSubjectId = mapping.get(`${Number(grade.subject_id)}|${classId}`);
    if (newSubjectId && newSubjectId !== Number(grade.subject_id)) {
      gradeStore.put({ ...grade, subject_id: newSubjectId });
    }
  }

  tx.objectStore('class_subjects').clear();
  settings.put({ key: SUBJECTS_MIGRATION_KEY, value: true });
  await txDone(tx);
  return true;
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
        s.createIndex('class_id', 'class_id', { unique: false });
      } else {
        const s = tx.objectStore('subjects');
        if (!s.indexNames.contains('class_id')) {
          s.createIndex('class_id', 'class_id', { unique: false });
        }
      }
      if (!db.objectStoreNames.contains('grades')) {
        const s = db.createObjectStore('grades', { keyPath: 'id', autoIncrement: true });
        s.createIndex('student_id', 'student_id');
        s.createIndex('subject_id', 'subject_id');
        s.createIndex('student_subject', ['student_id', 'subject_id']);
      }

      // Magasin hérité de la version 1.4.0. Il n'est plus utilisé par
      // l'application mais reste présent pour absorber les anciennes données.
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
            birthplace: student.birthplace || '',
            notes: student.notes || '',
          });
          cursor.continue();
        };
      } else if (event.oldVersion < 5) {
        // Ajoute le lieu de naissance aux élèves existants sans toucher au reste.
        const cursorReq = studentStore.openCursor();
        cursorReq.onsuccess = () => {
          const cursor = cursorReq.result;
          if (!cursor) return;
          const student = cursor.value;
          cursor.update({
            ...student,
            birthplace: student.birthplace || '',
          });
          cursor.continue();
        };
      }
    };
    req.onsuccess = async () => {
      const database = req.result;
      try {
        await migrateSubjectsPerClass(database);
        resolve(database);
      } catch (error) {
        database.close();
        reject(error);
      }
    };
    req.onerror = () => reject(req.error);
  });
}

/** Lit plusieurs magasins dans une seule transaction pour appliquer les invariants. */
async function loadValidationData(tx, stores) {
  const requests = [];
  const wanted = new Set(stores);
  const read = (name) => (
    wanted.has(name) ? reqp(tx.objectStore(name).getAll()) : Promise.resolve([])
  );
  requests.push(read('students'));
  requests.push(read('subjects'));
  requests.push(read('grades'));
  requests.push(read('classes'));
  requests.push(read('settings'));
  const [students, subjects, grades, classes, settingsRows] = await Promise.all(requests);
  const settings = Object.fromEntries(settingsRows.map((row) => [row.key, row.value]));
  return {
    students,
    subjects,
    grades,
    classes,
    settings,
    activeYear: settings.activeSchoolYear || '',
  };
}

/** Lecture cohérente de toute la base dans une transaction en lecture seule. */
export async function getAllData(db) {
  const stores = ['students', 'subjects', 'grades', 'classes', 'settings'];
  const tx = db.transaction(stores, 'readonly');
  const [students, subjects, grades, classes, settingsRows] = await Promise.all([
    reqp(tx.objectStore('students').getAll()),
    reqp(tx.objectStore('subjects').getAll()),
    reqp(tx.objectStore('grades').getAll()),
    reqp(tx.objectStore('classes').getAll()),
    reqp(tx.objectStore('settings').getAll()),
  ]);
  await txDone(tx);
  students.sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  subjects.sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  classes.sort((a, b) => (a.order ?? 999) - (b.order ?? 999) || a.name.localeCompare(b.name, 'fr'));
  const settings = Object.fromEntries(settingsRows.map((row) => [row.key, row.value]));
  return { students, subjects, grades, classes, settings };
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

export async function addStudent(db, student = {}) {
  const tx = db.transaction(['students', 'classes', 'settings'], 'readwrite');
  try {
    const data = await loadValidationData(tx, ['students', 'classes', 'settings']);
    const input = {
      ...student,
      school_year: student.school_year || currentSchoolYear(),
    };
    const validated = validateStudent(data, input, { defaultSchoolYear: currentSchoolYear() });
    const record = {
      ...validated,
      created_at: new Date().toISOString(),
    };
    const id = await reqp(tx.objectStore('students').add(record));
    await txDone(tx);
    return id;
  } catch (error) {
    try { tx.abort(); } catch (_) { /* transaction déjà terminée */ }
    throw error;
  }
}

export async function addSubject(db, data = {}) {
  const tx = db.transaction(['subjects', 'classes', 'settings', 'grades'], 'readwrite');
  try {
    const existing = await loadValidationData(tx, ['subjects', 'classes', 'settings', 'grades']);
    const record = validateSubject(existing, data);
    const id = await reqp(tx.objectStore('subjects').add({
      ...record,
      created_at: new Date().toISOString(),
    }));
    await txDone(tx);
    return id;
  } catch (error) {
    try { tx.abort(); } catch (_) { /* transaction déjà terminée */ }
    throw error;
  }
}

export async function updateStudent(db, id, data = {}) {
  const tx = db.transaction(['students', 'classes', 'settings'], 'readwrite');
  try {
    const store = tx.objectStore('students');
    const student = await reqp(store.get(Number(id)));
    if (!student) {
      await txDone(tx);
      return null;
    }
    const merged = {
      ...student,
      ...('name' in data ? { name: data.name } : {}),
      ...('class_id' in data ? { class_id: data.class_id } : {}),
      ...('school_year' in data ? { school_year: data.school_year } : {}),
      ...('sex' in data ? { sex: data.sex } : {}),
      ...('birthdate' in data ? { birthdate: data.birthdate } : {}),
      ...('birthplace' in data ? { birthplace: data.birthplace } : {}),
      ...('notes' in data ? { notes: data.notes } : {}),
    };
    const existing = await loadValidationData(tx, ['students', 'classes', 'settings']);
    const validated = validateStudent(existing, merged, {
      excludeId: student.id,
      defaultSchoolYear: currentSchoolYear(),
    });
    const next = { ...student, ...validated };
    store.put(next);
    await txDone(tx);
    return next;
  } catch (error) {
    try { tx.abort(); } catch (_) { /* transaction déjà terminée */ }
    throw error;
  }
}

export async function updateSubject(db, id, data = {}, options = {}) {
  const tx = db.transaction(['subjects', 'grades', 'classes', 'settings'], 'readwrite');
  const store = tx.objectStore('subjects');
  try {
    const subject = await reqp(store.get(Number(id)));
    if (!subject) {
      await txDone(tx);
      return null;
    }
    const existing = await loadValidationData(tx, ['subjects', 'grades', 'classes', 'settings']);
    const next = validateSubject(existing, { ...subject, ...data }, { excludeId: id });
    const record = { ...subject, ...next, updated_at: new Date().toISOString() };
    store.put(record);
    const factor = Number(options.gradeFactor);
    if (Number.isFinite(factor) && factor !== 1) {
      const gradeStore = tx.objectStore('grades');
      const grades = await reqp(
        gradeStore.index('subject_id').getAll(IDBKeyRange.only(Number(id))),
      );
      for (const grade of grades) {
        gradeStore.put({
          ...grade,
          value: Math.round(Number(grade.value) * factor * 100) / 100,
        });
      }
    }
    await txDone(tx);
    return record;
  } catch (error) {
    try { tx.abort(); } catch (_) { /* transaction déjà terminée */ }
    throw error;
  }
}

export async function updateGrade(db, id, value) {
  const tx = db.transaction(['grades', 'students', 'subjects'], 'readwrite');
  try {
    const store = tx.objectStore('grades');
    const grade = await reqp(store.get(Number(id)));
    if (!grade) {
      await txDone(tx);
      return null;
    }
    const existing = await loadValidationData(tx, ['grades', 'students', 'subjects']);
    const validated = validateGrade(existing, {
      student_id: grade.student_id,
      subject_id: grade.subject_id,
      value,
    });
    const next = { ...grade, value: validated.value };
    store.put(next);
    await txDone(tx);
    return next;
  } catch (error) {
    try { tx.abort(); } catch (_) { /* transaction déjà terminée */ }
    throw error;
  }
}

export async function deleteGrade(db, id) {
  const tx = db.transaction('grades', 'readwrite');
  tx.objectStore('grades').delete(Number(id));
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
  const stores = ['classes', 'students', 'subjects', 'grades'];
  if (db.objectStoreNames.contains('class_subjects')) stores.push('class_subjects');
  const tx = db.transaction(stores, 'readwrite');
  const count = await reqp(
    tx.objectStore('students').index('class_id').count(IDBKeyRange.only(Number(id))),
  );
  if (count > 0) {
    throw new Error('Cette classe contient encore des élèves.');
  }

  // Les matières appartiennent à la classe : elles disparaissent avec elle.
  const subjects = await reqp(
    tx.objectStore('subjects').index('class_id').getAll(IDBKeyRange.only(Number(id))),
  );
  for (const subject of subjects) {
    const grades = await reqp(
      tx.objectStore('grades').index('subject_id').getAll(IDBKeyRange.only(Number(subject.id))),
    );
    for (const grade of grades) tx.objectStore('grades').delete(grade.id);
    tx.objectStore('subjects').delete(subject.id);
  }

  tx.objectStore('classes').delete(Number(id));

  if (db.objectStoreNames.contains('class_subjects')) {
    const configs = await reqp(
      tx.objectStore('class_subjects').index('class_id').getAll(IDBKeyRange.only(Number(id))),
    );
    for (const row of configs) tx.objectStore('class_subjects').delete(row.id);
  }

  await txDone(tx);
}

/** Complète les matières anciennes ou incomplètes (classe, coefficient, arrondi…). */
export async function ensureSubjectDefaults(db, fallbackClassId = UNASSIGNED_CLASS_ID) {
  const tx = db.transaction('subjects', 'readwrite');
  const store = tx.objectStore('subjects');
  const subjects = await reqp(store.getAll());
  let updated = 0;
  for (const subject of subjects) {
    const next = normalizeSubject({
      ...subject,
      class_id: subject.class_id || fallbackClassId,
    });
    const changed = Number(subject.class_id) !== next.class_id
      || subject.name !== next.name
      || subject.scale !== next.scale
      || subject.coefficient !== next.coefficient
      || subject.counts !== next.counts
      || normalizeRounding(subject.rounding) !== next.rounding;
    if (changed) {
      store.put({ ...subject, ...next });
      updated += 1;
    }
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

export async function addGrade(db, input = {}) {
  const tx = db.transaction(['grades', 'students', 'subjects'], 'readwrite');
  try {
    const existing = await loadValidationData(tx, ['grades', 'students', 'subjects']);
    const validated = validateGrade(existing, input);
    const id = await reqp(tx.objectStore('grades').add({
      ...validated,
      created_at: new Date().toISOString(),
    }));
    await txDone(tx);
    return id;
  } catch (error) {
    try { tx.abort(); } catch (_) { /* transaction déjà terminée */ }
    throw error;
  }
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
  const stores = ['subjects', 'grades'];
  if (db.objectStoreNames.contains('class_subjects')) stores.push('class_subjects');
  const tx = db.transaction(stores, 'readwrite');
  tx.objectStore('subjects').delete(Number(id));
  const grades = await reqp(
    tx.objectStore('grades').index('subject_id').getAll(IDBKeyRange.only(Number(id))),
  );
  for (const grade of grades) tx.objectStore('grades').delete(grade.id);
  if (db.objectStoreNames.contains('class_subjects')) {
    const configs = await reqp(
      tx.objectStore('class_subjects').index('subject_id').getAll(IDBKeyRange.only(Number(id))),
    );
    for (const row of configs) tx.objectStore('class_subjects').delete(row.id);
  }
  await txDone(tx);
}

/**
 * Rattache les notes d'un élève à d'autres matières (changement de classe).
 * mappings : [{ from, to, factor }] où factor convertit l'ancien barème.
 */
export async function remapStudentGrades(db, studentId, mappings) {
  const byFrom = new Map(mappings.map((item) => [Number(item.from), item]));
  if (!byFrom.size) return;
  const tx = db.transaction('grades', 'readwrite');
  const store = tx.objectStore('grades');
  const grades = await reqp(
    store.index('student_id').getAll(IDBKeyRange.only(Number(studentId))),
  );
  for (const grade of grades) {
    const mapping = byFrom.get(Number(grade.subject_id));
    if (!mapping) continue;
    const factor = Number(mapping.factor) || 1;
    store.put({
      ...grade,
      subject_id: Number(mapping.to),
      value: Math.round(Number(grade.value) * factor * 100) / 100,
    });
  }
  await txDone(tx);
}

/**
 * Change la classe d'un élève, crée les matières manquantes, remappe/converit
 * ses notes et met à jour sa fiche dans une seule transaction IndexedDB.
 * plans : [{ source, target, factor }] ; quand target.id est absent, la matière
 * est créée dans la classe d'arrivée (target.class_id).
 */
export async function moveStudentWithGrades(db, studentId, data = {}, plans = []) {
  const tx = db.transaction(
    ['students', 'subjects', 'grades', 'classes', 'settings'],
    'readwrite',
  );
  try {
    const studentStore = tx.objectStore('students');
    const subjectStore = tx.objectStore('subjects');
    const gradeStore = tx.objectStore('grades');
    const student = await reqp(studentStore.get(Number(studentId)));
    if (!student) throw new Error('Élève introuvable.');
    const existing = await loadValidationData(
      tx,
      ['students', 'subjects', 'grades', 'classes', 'settings'],
    );

    const mappings = [];
    for (const plan of plans) {
      let targetId = Number(plan.target?.id);
      if (!plan.target?.id) {
        const classId = Number(plan.target?.class_id ?? data.class_id);
        const record = validateSubject(existing, { ...plan.target, class_id: classId });
        targetId = await reqp(subjectStore.add({
          ...record,
          created_at: new Date().toISOString(),
        }));
        existing.subjects.push({ ...record, id: targetId });
      }
      mappings.push({
        from: Number(plan.source.id),
        to: targetId,
        factor: Number(plan.factor) || 1,
      });
    }

    if (mappings.length) {
      const bySource = new Map(mappings.map((mapping) => [mapping.from, mapping]));
      const grades = await reqp(
        gradeStore.index('student_id').getAll(IDBKeyRange.only(Number(studentId))),
      );
      for (const grade of grades) {
        const mapping = bySource.get(Number(grade.subject_id));
        if (!mapping) continue;
        gradeStore.put({
          ...grade,
          subject_id: mapping.to,
          value: Math.round(Number(grade.value) * mapping.factor * 100) / 100,
        });
      }
    }

    const merged = {
      ...student,
      ...('name' in data ? { name: data.name } : {}),
      ...('class_id' in data ? { class_id: data.class_id } : {}),
      ...('school_year' in data ? { school_year: data.school_year } : {}),
      ...('sex' in data ? { sex: data.sex } : {}),
      ...('birthdate' in data ? { birthdate: data.birthdate } : {}),
      ...('birthplace' in data ? { birthplace: data.birthplace } : {}),
      ...('notes' in data ? { notes: data.notes } : {}),
    };
    const validated = validateStudent(existing, merged, {
      excludeId: student.id,
      defaultSchoolYear: currentSchoolYear(),
    });
    const next = { ...student, ...validated };
    studentStore.put(next);
    await txDone(tx);
    return next;
  } catch (error) {
    try { tx.abort(); } catch (_) { /* transaction déjà terminée */ }
    throw error;
  }
}

/**
 * Remplace toutes les données locales par une sauvegarde validée (voir backup.js)
 * dans une transaction multi-magasins unique.
 */
export async function replaceAllFromBackup(db, backup) {
  const stores = ['students', 'subjects', 'grades', 'classes', 'settings'];
  if (db.objectStoreNames.contains('class_subjects')) stores.push('class_subjects');
  const tx = db.transaction(stores, 'readwrite');
  try {
    for (const name of stores) tx.objectStore(name).clear();
    for (const klass of backup.data.classes) {
      tx.objectStore('classes').add({ id: klass.id, name: klass.name, order: klass.order });
    }
    for (const student of backup.data.students) {
      tx.objectStore('students').add(student);
    }
    for (const subject of backup.data.subjects) {
      tx.objectStore('subjects').add(subject);
    }
    for (const grade of backup.data.grades) {
      tx.objectStore('grades').add(grade);
    }
    const settingsStore = tx.objectStore('settings');
    const settings = backup.data.settings;
    settingsStore.put({ key: 'activeSchoolYear', value: settings.activeSchoolYear });
    settingsStore.put({ key: 'schoolYears', value: settings.schoolYears });
    settingsStore.put({ key: SUBJECTS_MIGRATION_KEY, value: true });
    await txDone(tx);
  } catch (error) {
    try { tx.abort(); } catch (_) { /* transaction déjà terminée */ }
    throw error;
  }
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

/** Vide les élèves, matières et notes, mais conserve classes et années. */
export async function clearAll(db) {
  const stores = ['students', 'subjects', 'grades'];
  if (db.objectStoreNames.contains('class_subjects')) stores.push('class_subjects');
  const tx = db.transaction(stores, 'readwrite');
  for (const name of stores) tx.objectStore(name).clear();
  await txDone(tx);
}
