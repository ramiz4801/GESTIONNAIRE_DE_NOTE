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

export async function addStudent(db, name) {
  const tx = db.transaction('students', 'readwrite');
  tx.objectStore('students').add({ name: name.trim() });
  await txDone(tx);
}

export async function addSubject(db, name, coefficient = 1) {
  const tx = db.transaction('subjects', 'readwrite');
  tx.objectStore('subjects').add({ name: name.trim(), coefficient: Number(coefficient) || 1 });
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

export async function clearAll(db) {
  const tx = db.transaction(['students', 'subjects', 'grades'], 'readwrite');
  tx.objectStore('students').clear();
  tx.objectStore('subjects').clear();
  tx.objectStore('grades').clear();
  await txDone(tx);
}

export async function replaceAll(db, data) {
  await clearAll(db);
  const tx = db.transaction(['students', 'subjects', 'grades'], 'readwrite');
  const sStore = tx.objectStore('students');
  const subStore = tx.objectStore('subjects');
  const gStore = tx.objectStore('grades');
  for (const s of data.students || []) sStore.put({ id: Number(s.id), name: String(s.name) });
  for (const s of data.subjects || []) subStore.put({ id: Number(s.id), name: String(s.name), coefficient: Number(s.coefficient ?? 1) || 1 });
  for (const g of data.grades || []) gStore.put({
    id: Number(g.id),
    student_id: Number(g.student_id),
    subject_id: Number(g.subject_id),
    value: Number(g.value),
    created_at: g.created_at || new Date().toISOString(),
  });
  await txDone(tx);
}
