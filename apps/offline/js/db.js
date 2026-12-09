const DB_NAME = 'gestionnaire-notes-offline';
const DB_VERSION = 1;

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
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('students')) {
        const s = db.createObjectStore('students', { keyPath: 'id', autoIncrement: true });
        s.createIndex('name', 'name', { unique: false });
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
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function all(db, store) {
  return reqp(db.transaction(store).objectStore(store).getAll());
}

export async function getAllData(db) {
  const [students, subjects, grades] = await Promise.all([all(db, 'students'), all(db, 'subjects'), all(db, 'grades')]);
  students.sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  subjects.sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  return { students, subjects, grades };
}

export function normalizeScale(value) {
  return Number(value) === 10 ? 10 : 20;
}

export async function addStudent(db, name) {
  const tx = db.transaction('students', 'readwrite');
  tx.objectStore('students').add({ name: name.trim() });
  await txDone(tx);
}

export async function addSubject(db, name, scale = 20) {
  const tx = db.transaction('subjects', 'readwrite');
  tx.objectStore('subjects').add({ name: name.trim(), scale: normalizeScale(scale) });
  await txDone(tx);
}

export async function updateStudent(db, id, name) {
  const tx = db.transaction('students', 'readwrite');
  const store = tx.objectStore('students');
  const student = await reqp(store.get(Number(id)));
  if (student) store.put({ ...student, name: name.trim() });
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
  const tx = db.transaction(['subjects', 'grades'], 'readwrite');
  tx.objectStore('subjects').delete(Number(id));
  const gStore = tx.objectStore('grades');
  const idx = gStore.index('subject_id');
  const req = idx.openCursor(IDBKeyRange.only(Number(id)));
  req.onsuccess = () => { const c = req.result; if (c) { c.delete(); c.continue(); } };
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

export async function clearAll(db) {
  const tx = db.transaction(['students', 'subjects', 'grades'], 'readwrite');
  tx.objectStore('students').clear();
  tx.objectStore('subjects').clear();
  tx.objectStore('grades').clear();
  await txDone(tx);
}
