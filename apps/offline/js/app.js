import {
  openDB,
  getAllData,
  addStudent,
  addSubject,
  addGrade,
  deleteStudent,
  deleteSubject,
  clearAll,
  updateSubjectScale,
  ensureSubjectScales,
  convertSubjectGrades,
  normalizeScale,
} from './db.js';
import { exportResultsExcel } from './exporters.js';

const SCALE_KEY = 'gdn-scale';
const DEFAULT_SCALE_KEY = 'gdn-default-scale';
const TABS = ['results', 'students', 'subjects', 'grades', 'data', 'about'];

let db;
let state = { students: [], subjects: [], grades: [], defaultScale: 20 };
let deferredPrompt = null;
let toastTimer = null;
let toastHideTimer = null;

const $ = (id) => document.getElementById(id);

function getStoredDefaultScale() {
  try {
    const raw = localStorage.getItem(DEFAULT_SCALE_KEY) ?? localStorage.getItem(SCALE_KEY);
    const value = Number(raw);
    return value === 10 ? 10 : 20;
  } catch (_) {
    return 20;
  }
}

function subjectScale(subject, data = state) {
  return normalizeScale(subject.scale || data.defaultScale);
}

function msg(text, type = '') {
  const el = $('toast');
  clearTimeout(toastTimer);
  clearTimeout(toastHideTimer);
  el.textContent = text;
  el.className = `toast ${type}`;
  el.hidden = false;
  requestAnimationFrame(() => el.classList.add('show'));
  toastTimer = setTimeout(() => {
    el.classList.remove('show');
    toastHideTimer = setTimeout(() => { el.hidden = true; }, 220);
  }, 3800);
}

function compute(data) {
  const studentStats = {};
  for (const student of data.students) {
    let sum = 0;
    let coefficient = 0;
    const perSubject = {};
    const perSubjectScale = {};
    for (const subject of data.subjects) {
      const grades = data.grades
        .filter((g) => g.student_id === student.id && g.subject_id === subject.id)
        .map((g) => Number(g.value));
      if (grades.length) {
        const average = grades.reduce((total, value) => total + value, 0) / grades.length;
        const scale = subjectScale(subject, data);
        perSubject[subject.id] = average;
        perSubjectScale[subject.id] = scale;
        // Une matière /20 compte coefficient 2, une matière /10 coefficient 1.
        sum += average;
        coefficient += scale / 10;
      }
    }
    studentStats[student.id] = {
      average: coefficient ? Math.min(10, sum / coefficient) : null,
      perSubject,
      perSubjectScale,
    };
  }

  const averages = data.students
    .map((student) => ({ student, average: studentStats[student.id].average }))
    .filter((entry) => entry.average !== null);
  const classAvg = averages.length
    ? averages.reduce((sum, entry) => sum + entry.average, 0) / averages.length
    : null;
  const best = averages.length
    ? averages.reduce((a, b) => (a.average >= b.average ? a : b))
    : null;
  const worst = averages.length
    ? averages.reduce((a, b) => (a.average <= b.average ? a : b))
    : null;

  return { studentStats, classAvg, best, worst };
}

function esc(value = '') {
  return String(value).replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[char]));
}

function formatValue(value) {
  return value == null ? '—' : Number(value).toFixed(2);
}

function render() {
  const query = $('search').value.trim().toLowerCase();
  const { studentStats, classAvg, best, worst } = compute(state);

  const previousStudent = $('gradeStudent').value;
  const previousSubject = $('gradeSubject').value;
  $('gradeStudent').innerHTML = '<option value="">Choisir un élève</option>'
    + state.students.map((student) => `<option value="${student.id}">${esc(student.name)}</option>`).join('');
  $('gradeSubject').innerHTML = '<option value="">Choisir une matière</option>'
    + state.subjects.map((subject) => {
      const scale = subjectScale(subject);
      return `<option value="${subject.id}">${esc(subject.name)} (/${scale})</option>`;
    }).join('');
  if (state.students.some((student) => String(student.id) === previousStudent)) {
    $('gradeStudent').value = previousStudent;
  }
  if (state.subjects.some((subject) => String(subject.id) === previousSubject)) {
    $('gradeSubject').value = previousSubject;
  }
  updateGradeInput();

  $('studentsCount').textContent = String(state.students.length);
  $('subjectsCount').textContent = String(state.subjects.length);

  $('studentsList').innerHTML = state.students.length
    ? state.students.map((student) => `
        <li>
          <span>${esc(student.name)}</span>
          <button class="icon-btn" type="button" data-del-student="${student.id}" aria-label="Supprimer ${esc(student.name)}" title="Supprimer">✕</button>
        </li>`).join('')
    : '<li class="empty">Aucun élève pour le moment.</li>';

  $('subjectsList').innerHTML = state.subjects.length
    ? state.subjects.map((subject) => {
        const scale = subjectScale(subject);
        return `
        <li class="subject-row">
          <span>${esc(subject.name)}</span>
          <select class="scale-select" data-subject-scale="${subject.id}" aria-label="Barème de ${esc(subject.name)}">
            <option value="10"${scale === 10 ? ' selected' : ''}>/10</option>
            <option value="20"${scale === 20 ? ' selected' : ''}>/20</option>
          </select>
          <button class="icon-btn" type="button" data-del-subject="${subject.id}" aria-label="Supprimer ${esc(subject.name)}" title="Supprimer">✕</button>
        </li>`;
      }).join('')
    : '<li class="empty">Aucune matière pour le moment.</li>';

  const headers = ['<th>Élève</th>']
    .concat(state.subjects.map((subject) => {
      const scale = subjectScale(subject);
      return `<th class="num">${esc(subject.name)} <span class="th-scale">/${scale}</span></th>`;
    }))
    .concat(['<th class="num">Moyenne /10</th>']);
  $('theadRow').innerHTML = headers.join('');

  const filtered = state.students.filter((student) => student.name.toLowerCase().includes(query));
  const emptyMessage = state.students.length
    ? 'Aucun élève ne correspond à la recherche.'
    : 'Ajoutez un élève pour commencer.';
  $('tbody').innerHTML = filtered.length
    ? filtered.map((student) => {
        const stats = studentStats[student.id];
        const cells = state.subjects.map((subject) => {
          const value = stats.perSubject[subject.id];
          return `<td class="num">${value != null ? value.toFixed(2) : '—'}</td>`;
        }).join('');
        return `<tr>
          <td>${esc(student.name)}</td>
          ${cells}
          <td class="num"><strong>${stats.average != null ? stats.average.toFixed(2) : '—'}</strong></td>
        </tr>`;
      }).join('')
    : `<tr><td colspan="${2 + state.subjects.length}" class="empty-cell">${emptyMessage}</td></tr>`;

  $('statClass').textContent = formatValue(classAvg);
  $('statBest').textContent = best ? `${best.student.name} · ${formatValue(best.average)}/10` : '—';
  $('statWorst').textContent = worst ? `${worst.student.name} · ${formatValue(worst.average)}/10` : '—';
}

function updateGradeInput() {
  const selected = state.subjects.find((subject) => String(subject.id) === $('gradeSubject').value);
  const scale = selected ? subjectScale(selected) : state.defaultScale;
  $('gradeValue').max = String(scale);
  $('gradeValue').placeholder = `Ex. ${scale === 10 ? '7,5' : '15,5'}`;
  $('gradeLabel').textContent = `Note /${scale}`;
  if (Number($('gradeValue').value) > scale) $('gradeValue').value = '';
}

async function refresh() {
  const data = await getAllData(db);
  state = { ...data, defaultScale: state.defaultScale };
  render();
}

function activateTab(name) {
  const target = TABS.includes(name) ? name : 'results';
  document.querySelectorAll('[role="tab"]').forEach((tab) => {
    const active = tab.dataset.tab === target;
    tab.setAttribute('aria-selected', String(active));
    tab.tabIndex = active ? 0 : -1;
  });
  document.querySelectorAll('[role="tabpanel"]').forEach((panel) => {
    panel.hidden = panel.id !== `tab-${target}`;
  });
  document.body.classList.toggle('tab-about', target === 'about');
}

function setupTabs() {
  const tabs = [...document.querySelectorAll('[role="tab"]')];
  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => activateTab(tab.dataset.tab));
    tab.addEventListener('keydown', (event) => {
      if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      let next = index;
      if (event.key === 'ArrowRight') next = (index + 1) % tabs.length;
      if (event.key === 'ArrowLeft') next = (index - 1 + tabs.length) % tabs.length;
      if (event.key === 'Home') next = 0;
      if (event.key === 'End') next = tabs.length - 1;
      tabs[next].focus();
      activateTab(tabs[next].dataset.tab);
    });
  });
  document.querySelectorAll('[data-go-tab]').forEach((button) => {
    button.addEventListener('click', () => activateTab(button.dataset.goTab));
  });
  activateTab('results');
}

async function handleExport(task, okMessage) {
  try {
    await task();
    msg(okMessage, 'ok');
  } catch (error) {
    msg(`Échec de l’export : ${error.message}`, 'err');
  }
}

async function changeSubjectScale(id, next) {
  const subject = state.subjects.find((item) => item.id === Number(id));
  if (!subject) return;
  const wanted = normalizeScale(next);
  const current = subjectScale(subject);
  if (wanted === current) return;
  const hasGrades = state.grades.some((grade) => grade.subject_id === Number(id));
  const example = wanted === 10 ? '15/20 devient 7,5/10' : '7,5/10 devient 15/20';
  if (hasGrades && !confirm(
    `Passer « ${subject.name} » sur ${wanted} ? Ses notes seront converties (ex. ${example}).`
  )) {
    render();
    return;
  }
  try {
    if (hasGrades) await convertSubjectGrades(db, id, wanted / current);
    await updateSubjectScale(db, id, wanted);
    await refresh();
    msg(`Barème de ${subject.name} passé sur ${wanted}.`, 'ok');
  } catch (error) {
    msg(`Impossible de changer le barème : ${error.message}`, 'err');
  }
}

async function seed() {
  if (state.students.length || state.subjects.length || state.grades.length) {
    msg('Réinitialisez les données avant de charger la démonstration.', 'err');
    return;
  }
  try {
    await addStudent(db, 'Alice');
    await addStudent(db, 'Brahim');
    await addStudent(db, 'Chloé');
    await addSubject(db, 'Mathématiques', 20);
    await addSubject(db, 'Français', 10);
    await addSubject(db, 'Histoire-Géographie', 20);
    await refresh();

    const findStudent = (name) => state.students.find((student) => student.name === name);
    const findSubject = (name) => state.subjects.find((subject) => subject.name === name);
    const demo = [
      ['Alice', 'Mathématiques', 15], ['Alice', 'Français', 7], ['Alice', 'Histoire-Géographie', 13],
      ['Brahim', 'Mathématiques', 9], ['Brahim', 'Français', 5.5], ['Brahim', 'Histoire-Géographie', 10],
      ['Chloé', 'Mathématiques', 17], ['Chloé', 'Français', 8], ['Chloé', 'Histoire-Géographie', 18],
    ];
    for (const [studentName, subjectName, value] of demo) {
      const student = findStudent(studentName);
      const subject = findSubject(subjectName);
      if (student && subject) {
        await addGrade(db, {
          student_id: student.id,
          subject_id: subject.id,
          value,
        });
      }
    }
    await refresh();
    msg('Données de démonstration chargées.', 'ok');
  } catch (error) {
    msg(`Impossible de charger la démonstration : ${error.message}`, 'err');
  }
}

function bind() {
  $('studentForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const name = $('studentName').value.trim();
    if (!name) return;
    try {
      await addStudent(db, name);
      $('studentName').value = '';
      await refresh();
      msg('Élève ajouté.', 'ok');
    } catch (error) {
      msg(`Impossible d’ajouter l’élève : ${error.message}`, 'err');
    }
  });

  $('subjectForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const name = $('subjectName').value.trim();
    if (!name) return;
    try {
      await addSubject(db, name, $('subjectScale').value);
      $('subjectName').value = '';
      await refresh();
      msg('Matière ajoutée.', 'ok');
    } catch (error) {
      msg(`Impossible d’ajouter la matière : ${error.message}`, 'err');
    }
  });

  $('gradeSubject').addEventListener('change', updateGradeInput);

  $('gradeForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const studentId = $('gradeStudent').value;
    const subjectId = $('gradeSubject').value;
    const value = Number.parseFloat($('gradeValue').value.replace(',', '.'));
    if (!studentId || !subjectId || Number.isNaN(value)) {
      msg('Choisissez un élève, une matière et saisissez une note.', 'err');
      return;
    }
    const selectedSubject = state.subjects.find((subject) => String(subject.id) === subjectId);
    const max = selectedSubject ? subjectScale(selectedSubject) : state.defaultScale;
    if (value < 0 || value > max) {
      msg(`La note doit être comprise entre 0 et ${max}.`, 'err');
      return;
    }
    try {
      await addGrade(db, { student_id: studentId, subject_id: subjectId, value });
      $('gradeValue').value = '';
      await refresh();
      msg('Note enregistrée.', 'ok');
    } catch (error) {
      msg(`Impossible d’enregistrer la note : ${error.message}`, 'err');
    }
  });

  $('search').addEventListener('input', render);

  document.body.addEventListener('click', async (event) => {
    const deleteStudentId = event.target.getAttribute('data-del-student');
    const deleteSubjectId = event.target.getAttribute('data-del-subject');
    if (deleteStudentId && confirm('Supprimer cet élève et ses notes ?')) {
      await deleteStudent(db, deleteStudentId);
      await refresh();
      msg('Élève supprimé.', 'ok');
    }
    if (deleteSubjectId && confirm('Supprimer cette matière et ses notes ?')) {
      await deleteSubject(db, deleteSubjectId);
      await refresh();
      msg('Matière supprimée.', 'ok');
    }
  });

  document.body.addEventListener('change', async (event) => {
    const subjectId = event.target.getAttribute('data-subject-scale');
    if (subjectId) await changeSubjectScale(subjectId, Number(event.target.value));
  });

  $('exportExcelBtn').addEventListener('click', () => handleExport(
    () => exportResultsExcel(state, compute(state)),
    'Export Excel généré.'
  ));

  $('resetBtn').addEventListener('click', async () => {
    if (!confirm('Supprimer définitivement tous les élèves, matières et notes ?')) return;
    await clearAll(db);
    await refresh();
    msg('Toutes les données ont été supprimées.', 'ok');
  });

  $('seedBtn').addEventListener('click', seed);

  window.addEventListener('online', updateNet);
  window.addEventListener('offline', updateNet);
  updateNet();

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredPrompt = event;
    $('installBtn').hidden = false;
  });
  $('installBtn').addEventListener('click', async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    await deferredPrompt.userChoice;
    deferredPrompt = null;
    $('installBtn').hidden = true;
  });
}

function updateNet() {
  const el = $('netStatus');
  if (window.Capacitor?.isNativePlatform?.()) {
    el.textContent = 'Données locales';
    el.className = 'pill online';
    return;
  }
  const online = navigator.onLine;
  el.textContent = online ? 'En ligne' : 'Hors ligne';
  el.className = `pill${online ? ' online' : ''}`;
}

async function registerSW() {
  if ('serviceWorker' in navigator) {
    try {
      await navigator.serviceWorker.register('./sw.js');
    } catch (error) {
      console.warn('Service Worker indisponible', error);
    }
  }
}

(async function init() {
  state.defaultScale = getStoredDefaultScale();
  try {
    db = await openDB();
    await ensureSubjectScales(db, state.defaultScale);
    bind();
    setupTabs();
    await refresh();
  } catch (error) {
    msg(`Impossible d’ouvrir le stockage local : ${error.message}`, 'err');
    return;
  }
  // Dans l'APK, les fichiers sont déjà embarqués : pas de Service Worker.
  if (!window.Capacitor?.isNativePlatform?.()) await registerSW();
})();
