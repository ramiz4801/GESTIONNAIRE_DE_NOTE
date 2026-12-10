import {
  openDB,
  getAllData,
  ensureSchoolSettings,
  addStudent,
  addSubject,
  addGrade,
  deleteStudent,
  deleteSubject,
  clearAll,
  updateStudent,
  updateSubjectName,
  updateGrade,
  deleteGrade,
  ensureSubjectScales,
  addClass,
  renameClass,
  deleteClass,
  setActiveSchoolYear,
  addSchoolYear,
  deleteSchoolYear,
  currentSchoolYear,
  UNASSIGNED_CLASS_ID,
  saveClassSubject,
  resetClassSubject,
  convertClassSubjectGrades,
  convertStudentGrades,
} from './db.js';
import {
  classSubjectEntries,
  classSubjectConfig,
  subjectsForClass,
  scopeSubjects,
  roundSubjectAverage,
  weightedGeneralAverage,
  normalizeScale,
} from './subjects.js';
import { exportResultsExcel } from './exporters.js';

const SCALE_KEY = 'gdn-scale';
const DEFAULT_SCALE_KEY = 'gdn-default-scale';
const CLASS_FILTER_KEY = 'gdn-class-filter';
const GRADES_PAGE_SIZE = 100;
const TABS = ['results', 'students', 'subjects', 'grades', 'data', 'about'];

let db;
let state = {
  students: [],
  subjects: [],
  grades: [],
  classes: [],
  classSubjects: [],
  settings: {},
  defaultScale: 20,
  activeYear: '',
  classFilter: 'all',
};
let deferredPrompt = null;
let toastTimer = null;
let toastHideTimer = null;
let activeTab = 'results';
let appReady = false;
let gradePage = 1;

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

function getStoredClassFilter() {
  try {
    return localStorage.getItem(CLASS_FILTER_KEY) || 'all';
  } catch (_) {
    return 'all';
  }
}

function storeClassFilter(value) {
  try {
    localStorage.setItem(CLASS_FILTER_KEY, value);
  } catch (_) {
    // Stockage local indisponible : le filtre reste valable pour la session.
  }
}

function studentYear(student) {
  return student.school_year || state.activeYear;
}

function classOf(student, data = state) {
  return data.classes.find((item) => item.id === Number(student.class_id));
}

function classNameOf(student, data = state) {
  return classOf(student, data)?.name || 'Non affecté';
}

function classNameById(id, data = state) {
  return data.classes.find((item) => item.id === Number(id))?.name || 'Non affecté';
}

function yearStudentsOf(data = state) {
  return data.students.filter((student) => studentYear(student) === data.activeYear);
}

function scopedStudentsOf(data = state) {
  const students = yearStudentsOf(data);
  if (data.classFilter === 'all') return students;
  return students.filter((student) => Number(student.class_id) === Number(data.classFilter));
}

function sexLabel(value) {
  if (value === 'F') return 'Fille';
  if (value === 'M') return 'Garçon';
  return '';
}

function formatBirthdate(value) {
  if (!value) return '';
  const parts = String(value).split('-');
  if (parts.length !== 3) return value;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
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

function buildGradeIndex(grades) {
  const index = new Map();
  for (const grade of grades) {
    const key = `${Number(grade.student_id)}|${Number(grade.subject_id)}`;
    let bucket = index.get(key);
    if (!bucket) {
      bucket = { sum: 0, count: 0 };
      index.set(key, bucket);
    }
    bucket.sum += Number(grade.value);
    bucket.count += 1;
  }
  return index;
}

function compute(data, students = data.students) {
  const gradeIndex = buildGradeIndex(data.grades);
  const studentStats = {};
  for (const student of students) {
    const weighted = [];
    const perSubject = {};
    for (const subject of data.subjects) {
      const config = classSubjectConfig(data, student.class_id, subject.id);
      if (!config || !config.active) continue;
      const bucket = gradeIndex.get(`${Number(student.id)}|${Number(subject.id)}`);
      if (!bucket || !bucket.count) continue;
      const average = roundSubjectAverage(bucket.sum / bucket.count, config);
      perSubject[subject.id] = average;
      weighted.push({
        average,
        scale: config.scale,
        coefficient: config.coefficient,
        counts: config.counts,
      });
    }
    studentStats[student.id] = {
      average: weightedGeneralAverage(weighted),
      perSubject,
    };
  }

  const averages = students
    .map((student) => ({ student, average: studentStats[student.id].average }))
    .filter((entry) => entry.average !== null)
    .sort((a, b) => b.average - a.average || a.student.name.localeCompare(b.student.name, 'fr'));

  const ranks = {};
  averages.forEach((entry, index) => {
    const previous = averages[index - 1];
    ranks[entry.student.id] = previous && Math.abs(previous.average - entry.average) < 0.0001
      ? ranks[previous.student.id]
      : index + 1;
  });

  const classAvg = averages.length
    ? averages.reduce((sum, entry) => sum + entry.average, 0) / averages.length
    : null;
  const best = averages.length ? averages[0] : null;
  const worst = averages.length ? averages[averages.length - 1] : null;

  return { studentStats, averages, ranks, classAvg, best, worst };
}

/** Résumé d’un sous-ensemble à partir des statistiques déjà calculées pour l’année. */
function summarizeStudents(stats, students) {
  const averages = students
    .map((student) => ({ student, average: stats.studentStats[student.id]?.average ?? null }))
    .filter((entry) => entry.average !== null)
    .sort((a, b) => b.average - a.average || a.student.name.localeCompare(b.student.name, 'fr'));
  const classAvg = averages.length
    ? averages.reduce((sum, entry) => sum + entry.average, 0) / averages.length
    : null;
  return {
    classAvg,
    best: averages[0] || null,
    worst: averages[averages.length - 1] || null,
  };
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

function classOptions(selected, includeEmpty = false) {
  const options = state.classes.map((item) => (
    `<option value="${item.id}"${Number(selected) === item.id ? ' selected' : ''}>${esc(item.name)}</option>`
  ));
  if (!options.length && includeEmpty) {
    options.push('<option value="">Aucune classe</option>');
  }
  return options.join('');
}

function renderYearSelect() {
  const years = [...(state.settings.schoolYears || [])].sort().reverse();
  $('schoolYearSelect').innerHTML = years
    .map((year) => `<option value="${esc(year)}"${year === state.activeYear ? ' selected' : ''}>${esc(year)}</option>`)
    .join('');
  $('schoolYearSelect').value = state.activeYear;
}

function renderClassChips(yearStudents) {
  const counts = new Map();
  for (const student of yearStudents) {
    const id = Number(student.class_id);
    counts.set(id, (counts.get(id) || 0) + 1);
  }
  const chips = [`
    <button class="class-chip${state.classFilter === 'all' ? ' active' : ''}" type="button"
      data-class-filter="all" aria-pressed="${state.classFilter === 'all'}">
      <span>Toute l’école</span><span class="class-chip-count">${yearStudents.length}</span>
    </button>`];
  for (const item of state.classes) {
    const count = counts.get(item.id) || 0;
    const active = String(state.classFilter) === String(item.id);
    chips.push(`
      <button class="class-chip${active ? ' active' : ''}" type="button"
        data-class-filter="${item.id}" aria-pressed="${active}">
        <span>${esc(item.name)}</span><span class="class-chip-count">${count}</span>
      </button>`);
  }
  $('classChips').innerHTML = chips.join('');
}

function renderStats(stats) {
  const scoped = scopedStudentsOf();
  const filterLabel = state.classFilter === 'all'
    ? 'Moyenne de l’école'
    : `Moyenne ${classNameById(state.classFilter)}`;
  $('statClassLabel').textContent = filterLabel;
  $('statClass').textContent = formatValue(stats.classAvg);
  $('statBest').textContent = stats.best
    ? `${stats.best.student.name} · ${formatValue(stats.best.average)}/10`
    : '—';
  $('statWorst').textContent = stats.worst
    ? `${stats.worst.student.name} · ${formatValue(stats.worst.average)}/10`
    : '—';

  const scope = state.classFilter === 'all' ? 'Toute l’école' : classNameById(state.classFilter);
  $('scopeSummary').textContent = `${scope} · ${scoped.length} élève${scoped.length > 1 ? 's' : ''}`;
  return stats;
}

function renderStudentForm(yearStudents) {
  const previous = $('studentClass').value;
  $('studentClass').innerHTML = classOptions(state.classFilter === 'all' ? previous : state.classFilter);
  let wanted = state.classFilter === 'all' ? previous : String(state.classFilter);
  if (!wanted) wanted = state.classes[0] ? String(state.classes[0].id) : '';
  if ([...$('studentClass').options].some((option) => option.value === wanted)) {
    $('studentClass').value = wanted;
  }
  $('studentForm').querySelector('button[type="submit"]').disabled = !state.classes.length;
  $('studentsCount').textContent = String(yearStudents.length);
}

function renderStudents(yearStudents) {
  const scoped = scopedStudentsOf();
  $('studentsCount').textContent = String(scoped.length);
  $('studentsList').innerHTML = scoped.length
    ? scoped.map((student) => {
        const klass = classNameOf(student);
        const details = [sexLabel(student.sex), student.birthdate ? formatBirthdate(student.birthdate) : '']
          .filter(Boolean).join(' · ');
        return `
        <li class="list-item">
          <details class="list-edit">
            <summary>
              <span class="list-main">
                <span>${esc(student.name)}</span>
                <span class="list-sub">${esc(klass)}${details ? ` · ${esc(details)}` : ''}</span>
              </span>
              <span class="icon-btn edit" aria-hidden="true" title="Modifier">✎</span>
            </summary>
            <form class="edit-form edit-form-student" data-save-student="${student.id}">
              <div class="edit-grid">
                <label>Nom et prénom
                  <input name="name" value="${esc(student.name)}" maxlength="100" required aria-label="Nom de ${esc(student.name)}">
                </label>
                <label>Classe
                  <select name="class_id" required>${classOptions(student.class_id)}</select>
                </label>
                <label>Sexe
                  <select name="sex">
                    <option value=""${!student.sex ? ' selected' : ''}>Non précisé</option>
                    <option value="F"${student.sex === 'F' ? ' selected' : ''}>Fille</option>
                    <option value="M"${student.sex === 'M' ? ' selected' : ''}>Garçon</option>
                  </select>
                </label>
                <label>Date de naissance
                  <input type="date" name="birthdate" value="${esc(student.birthdate || '')}" aria-label="Date de naissance de ${esc(student.name)}">
                </label>
              </div>
              <label class="edit-notes">Observations
                <textarea name="notes" rows="2" maxlength="500" placeholder="Facultatif : suivi, remarques…">${esc(student.notes || '')}</textarea>
              </label>
              <button class="btn btn-primary btn-sm" type="submit">Enregistrer</button>
            </form>
          </details>
          <button class="icon-btn" type="button" data-del-student="${student.id}" aria-label="Supprimer ${esc(student.name)}" title="Supprimer">✕</button>
        </li>`;
      }).join('')
    : `<li class="empty">${yearStudents.length ? 'Aucun élève dans cette classe.' : 'Aucun élève pour cette année scolaire.'}</li>`;
}

function formatCoefficient(value) {
  return Number(value).toLocaleString('fr-FR', { maximumFractionDigits: 2 });
}

function renderSubjects() {
  $('subjectsCount').textContent = String(state.subjects.length);
  $('subjectsList').innerHTML = state.subjects.length
    ? state.subjects.map((subject) => {
        const scale = normalizeScale(subject.scale);
        return `
        <li class="subject-row list-item">
          <details class="list-edit">
            <summary>
              <span class="list-main">
                <span>${esc(subject.name)} <span class="meta">· barème /${scale} par défaut</span></span>
              </span>
              <span class="icon-btn edit" aria-hidden="true" title="Renommer">✎</span>
            </summary>
            <form class="edit-form" data-save-subject="${subject.id}">
              <input name="name" value="${esc(subject.name)}" maxlength="100" required aria-label="Nouveau nom pour ${esc(subject.name)}">
              <button class="btn btn-primary btn-sm" type="submit">Enregistrer</button>
            </form>
          </details>
          <button class="icon-btn" type="button" data-del-subject="${subject.id}" aria-label="Supprimer ${esc(subject.name)}" title="Supprimer">✕</button>
        </li>`;
      }).join('')
    : '<li class="empty">Aucune matière pour le moment.</li>';
  renderClassSubjects();
}

function renderClassSubjects() {
  const select = $('subjectClassSelect');
  if (!select) return;
  const previous = select.value || (state.classFilter !== 'all' ? String(state.classFilter) : '');
  select.innerHTML = state.classes.length
    ? state.classes.map((klass) => `<option value="${klass.id}">${esc(klass.name)}</option>`).join('')
    : '<option value="">Aucune classe</option>';
  const wanted = state.classes.some((klass) => String(klass.id) === previous)
    ? previous
    : (state.classes[0] ? String(state.classes[0].id) : '');
  if (wanted) select.value = wanted;
  const classId = Number(select.value);
  const classItem = state.classes.find((klass) => klass.id === classId);
  const entries = classItem ? classSubjectEntries(state, classId) : [];
  const activeCount = entries.filter((entry) => entry.config.active).length;
  $('classSubjectsCount').textContent = classItem ? `${activeCount}/${entries.length}` : '0';
  $('classSubjectsHint').textContent = classItem
    ? `Barème, coefficient et arrondi utilisés pour les élèves de ${classItem.name}.`
    : 'Ajoutez une classe pour configurer ses matières.';

  $('classSubjectsList').innerHTML = !classItem
    ? '<li class="empty">Aucune classe disponible.</li>'
    : (entries.length ? entries.map((entry) => {
      const config = entry.config;
      const overridden = (state.classSubjects || []).some((row) => (
        Number(row.class_id) === classId && Number(row.subject_id) === Number(entry.id)
      ));
      const details = [`/${config.scale}`, `coef ${formatCoefficient(config.coefficient)}`];
      if (!config.counts) details.push('hors moyenne');
      if (config.rounding) details.push(`arrondi ${formatCoefficient(config.rounding)}`);
      if (!config.active) details.push('non suivie');
      return `
      <li class="subject-row list-item${config.active ? '' : ' subject-row-off'}">
        <details class="list-edit">
          <summary>
            <span class="list-main">
              <span>${esc(config.name)}</span>
              <span class="list-sub">${details.join(' · ')}</span>
            </span>
            <span class="icon-btn edit" aria-hidden="true" title="Configurer">✎</span>
          </summary>
          <form class="edit-form edit-form-subject" data-save-class-subject="${entry.id}" data-class-id="${classId}">
            <div class="edit-grid">
              <label>Nom affiché
                <input name="name" value="${esc(config.name)}" maxlength="100" required aria-label="Nom affiché de ${esc(entry.name)} en ${esc(classItem.name)}">
              </label>
              <label>Barème
                <select name="scale">
                  <option value="10"${config.scale === 10 ? ' selected' : ''}>Sur 10</option>
                  <option value="20"${config.scale === 20 ? ' selected' : ''}>Sur 20</option>
                </select>
              </label>
              <label>Coefficient
                <input name="coefficient" type="number" min="0" max="100" step="0.1" value="${config.coefficient}" inputmode="decimal" aria-label="Coefficient de ${esc(entry.name)}">
              </label>
              <label>Arrondi de la moyenne
                <select name="rounding">
                  <option value="0"${config.rounding === 0 ? ' selected' : ''}>Aucun</option>
                  <option value="0.25"${config.rounding === 0.25 ? ' selected' : ''}>0,25 point</option>
                  <option value="0.5"${config.rounding === 0.5 ? ' selected' : ''}>0,5 point</option>
                  <option value="1"${config.rounding === 1 ? ' selected' : ''}>1 point</option>
                </select>
              </label>
            </div>
            <label class="check-line">
              <input type="checkbox" name="counts"${config.counts ? ' checked' : ''}> Compte dans la moyenne générale
            </label>
            <label class="check-line">
              <input type="checkbox" name="active"${config.active ? ' checked' : ''}> Matière suivie dans cette classe
            </label>
            <div class="form-actions">
              <button class="btn btn-primary btn-sm" type="submit">Enregistrer</button>
              ${overridden ? `<button class="btn btn-soft btn-sm" type="button" data-reset-class-subject="${entry.id}" data-class-id="${classId}">Réinitialiser</button>` : ''}
            </div>
          </form>
        </details>
      </li>`;
    }).join('') : '<li class="empty">Ajoutez d’abord une matière au catalogue.</li>');
}

function availableGradeSubjects() {
  const studentId = Number($('gradeStudent').value);
  const student = state.students.find((item) => item.id === studentId);
  if (student) return subjectsForClass(state, student.class_id);
  return state.subjects.map((subject) => ({
    ...subject,
    name: subject.name,
    config: null,
    fallbackScale: normalizeScale(subject.scale),
  }));
}

function renderGradeSubjectOptions() {
  const previous = $('gradeSubject').value;
  const subjects = availableGradeSubjects();
  $('gradeSubject').innerHTML = '<option value="">Choisir une matière</option>'
    + subjects.map((subject) => {
      const scale = subject.config ? subject.config.scale : subject.fallbackScale;
      return `<option value="${subject.id}">${esc(subject.name)} (/${scale})</option>`;
    }).join('');
  if (subjects.some((subject) => String(subject.id) === previous)) {
    $('gradeSubject').value = previous;
  }
  updateGradeInput();
}

function renderGrades() {
  const scoped = scopedStudentsOf();
  const previousStudent = $('gradeStudent').value;
  $('gradeStudent').innerHTML = scoped.length
    ? '<option value="">Choisir un élève</option>'
      + scoped.map((student) => (
        `<option value="${student.id}">${esc(student.name)} — ${esc(classNameOf(student))}</option>`
      )).join('')
    : '<option value="">Aucun élève dans cette sélection</option>';
  if (scoped.some((student) => String(student.id) === previousStudent)) {
    $('gradeStudent').value = previousStudent;
  }

  renderGradeSubjectOptions();

  const studentById = new Map(state.students.map((student) => [student.id, student]));
  const subjectById = new Map(state.subjects.map((subject) => [subject.id, subject]));
  const scopedIds = new Set(scoped.map((student) => student.id));
  const subjectLabel = (student, subjectId) => {
    const config = classSubjectConfig(state, student.class_id, subjectId);
    const subject = subjectById.get(subjectId);
    return {
      name: config?.name || subject?.name || '',
      scale: config?.scale || normalizeScale(subject?.scale),
    };
  };
  const sortedGrades = state.grades
    .filter((grade) => scopedIds.has(grade.student_id))
    .sort((a, b) => {
      const studentA = studentById.get(a.student_id)?.name || '';
      const studentB = studentById.get(b.student_id)?.name || '';
      const byStudent = studentA.localeCompare(studentB, 'fr');
      if (byStudent) return byStudent;
      const subjectA = subjectById.get(a.subject_id)?.name || '';
      const subjectB = subjectById.get(b.subject_id)?.name || '';
      return subjectA.localeCompare(subjectB, 'fr') || a.id - b.id;
    });
  const query = ($('gradeSearch')?.value || '').trim().toLowerCase();
  const filteredGrades = query
    ? sortedGrades.filter((grade) => {
      const student = studentById.get(grade.student_id);
      const studentName = student?.name || '';
      const subjectName = student ? subjectLabel(student, grade.subject_id).name : '';
      return `${studentName} ${subjectName}`.toLowerCase().includes(query);
    })
    : sortedGrades;
  const pageCount = Math.max(1, Math.ceil(filteredGrades.length / GRADES_PAGE_SIZE));
  gradePage = Math.min(Math.max(1, gradePage), pageCount);
  const start = (gradePage - 1) * GRADES_PAGE_SIZE;
  const pageGrades = filteredGrades.slice(start, start + GRADES_PAGE_SIZE);

  $('gradesCount').textContent = String(sortedGrades.length);
  $('gradesList').innerHTML = pageGrades.length
    ? pageGrades.map((grade) => {
        const student = studentById.get(grade.student_id);
        if (!student) return '';
        const { name, scale } = subjectLabel(student, grade.subject_id);
        return `
        <li class="grade-row list-item">
          <details class="list-edit">
            <summary>
              <span class="list-main">
                <span>${esc(student.name)} <span class="meta">· ${esc(name)}</span></span>
                <span class="list-sub">${esc(classNameOf(student))}</span>
              </span>
              <strong class="grade-value">${Number(grade.value).toFixed(2)} <span class="meta">/${scale}</span></strong>
              <span class="icon-btn edit" aria-hidden="true" title="Modifier">✎</span>
            </summary>
            <form class="edit-form" data-save-grade="${grade.id}">
              <input name="value" type="number" min="0" max="${scale}" step="0.25" value="${Number(grade.value)}" required inputmode="decimal" aria-label="Note de ${esc(student.name)} en ${esc(name)} sur ${scale}">
              <button class="btn btn-primary btn-sm" type="submit">Enregistrer</button>
            </form>
          </details>
          <button class="icon-btn" type="button" data-del-grade="${grade.id}" aria-label="Supprimer la note de ${esc(student.name)} en ${esc(name)}" title="Supprimer">✕</button>
        </li>`;
      }).join('')
    : `<li class="empty">${sortedGrades.length ? 'Aucune note ne correspond à la recherche.' : 'Aucune note pour cette sélection.'}</li>`;

  const pager = $('gradesPager');
  if (pager) {
    pager.innerHTML = filteredGrades.length
      ? `<button class="btn btn-soft btn-sm" type="button" data-grade-page="prev"${gradePage <= 1 ? ' disabled' : ''}>‹ Précédent</button>
         <span class="pager-info">${start + 1}–${start + pageGrades.length} sur ${filteredGrades.length} · page ${gradePage}/${pageCount}</span>
         <button class="btn btn-soft btn-sm" type="button" data-grade-page="next"${gradePage >= pageCount ? ' disabled' : ''}>Suivant ›</button>`
      : '';
  }
}

function renderResults(stats, yearStats) {
  const query = $('search').value.trim().toLowerCase();
  const scoped = scopedStudentsOf();
  const columns = scopeSubjects(state, state.classFilter);

  const headers = ['<th>Élève</th>', '<th>Classe</th>']
    .concat(columns.map((column) => {
      const scale = column.config?.scale;
      return `<th class="num">${esc(column.name)}${scale ? ` <span class="th-scale">/${scale}</span>` : ''}</th>`;
    }))
    .concat(['<th class="num">Moyenne /10</th>', '<th class="num">Rang</th>']);
  $('theadRow').innerHTML = headers.join('');

  const filtered = scoped.filter((student) => student.name.toLowerCase().includes(query));
  const emptyMessage = scoped.length
    ? 'Aucun élève ne correspond à la recherche.'
    : 'Ajoutez un élève dans cette classe pour commencer.';
  $('tbody').innerHTML = filtered.length
    ? filtered.map((student) => {
        const studentStat = stats.studentStats[student.id];
        const cells = columns.map((column) => {
          const config = classSubjectConfig(state, student.class_id, column.id);
          const value = studentStat.perSubject[column.id];
          if (!config || !config.active || value == null) return '<td class="num">—</td>';
          return `<td class="num" title="${esc(config.name)} : ${value.toFixed(2)}/${config.scale}">${value.toFixed(2)}</td>`;
        }).join('');
        return `<tr>
          <td>${esc(student.name)}</td>
          <td><span class="class-badge">${esc(classNameOf(student))}</span></td>
          ${cells}
          <td class="num"><strong>${studentStat.average != null ? studentStat.average.toFixed(2) : '—'}</strong></td>
          <td class="num">${stats.ranks[student.id] ?? '—'}</td>
        </tr>`;
      }).join('')
    : `<tr><td colspan="${4 + columns.length}" class="empty-cell">${emptyMessage}</td></tr>`;

  const yearStudents = yearStudentsOf();
  const rows = state.classes
    .map((klass) => {
      const students = yearStudents.filter((student) => Number(student.class_id) === klass.id);
      const classStats = summarizeStudents(yearStats, students);
      return { klass, students, classStats };
    })
    .filter((entry) => entry.students.length || entry.klass.id !== UNASSIGNED_CLASS_ID);
  const summaryRows = rows.map((entry) => `
    <tr>
      <td>${esc(entry.klass.name)}</td>
      <td class="num">${entry.students.length}</td>
      <td class="num"><strong>${formatValue(entry.classStats.classAvg)}</strong></td>
      <td>${entry.classStats.best ? `${esc(entry.classStats.best.student.name)} · ${formatValue(entry.classStats.best.average)}/10` : '—'}</td>
    </tr>`).join('');
  $('classSummaryBody').innerHTML = `${summaryRows}
    <tr class="summary-total">
      <td>Toute l’école</td>
      <td class="num">${yearStudents.length}</td>
      <td class="num"><strong>${formatValue(yearStats.classAvg)}</strong></td>
      <td>${yearStats.best ? `${esc(yearStats.best.student.name)} · ${formatValue(yearStats.best.average)}/10` : '—'}</td>
    </tr>`;
  $('classSummaryYear').textContent = state.activeYear;
}

function renderClasses() {
  $('classesCount').textContent = String(state.classes.length);
  $('classesList').innerHTML = state.classes.length
    ? state.classes.map((klass) => {
        const total = state.students.filter((student) => Number(student.class_id) === klass.id).length;
        return `
        <li class="subject-row list-item">
          <details class="list-edit">
            <summary>
              <span class="list-main">
                <span>${esc(klass.name)}</span>
                <span class="list-sub">${total} élève${total > 1 ? 's' : ''} au total</span>
              </span>
              <span class="icon-btn edit" aria-hidden="true" title="Renommer">✎</span>
            </summary>
            <form class="edit-form" data-save-class="${klass.id}">
              <input name="name" value="${esc(klass.name)}" maxlength="30" required aria-label="Nouveau nom pour ${esc(klass.name)}">
              <button class="btn btn-primary btn-sm" type="submit">Renommer</button>
            </form>
          </details>
          <button class="icon-btn" type="button" data-del-class="${klass.id}" aria-label="Supprimer ${esc(klass.name)}" title="Supprimer">✕</button>
        </li>`;
      }).join('')
    : '<li class="empty">Aucune classe. Ajoutez-en une pour inscrire des élèves.</li>';
}

function renderYears() {
  const years = [...(state.settings.schoolYears || [])].sort().reverse();
  $('yearsList').innerHTML = years.map((year) => {
    const count = state.students.filter((student) => studentYear(student) === year).length;
    const active = year === state.activeYear;
    const canDelete = years.length > 1 && count === 0;
    return `
      <li class="year-row list-item">
        <div class="year-info">
          <strong>${esc(year)}</strong>
          <span class="list-sub">${count} élève${count > 1 ? 's' : ''}</span>
        </div>
        ${active ? '<span class="badge active-badge">Active</span>'
          : `<button class="btn btn-soft btn-sm" type="button" data-activate-year="${esc(year)}">Ouvrir</button>`}
        ${canDelete ? `<button class="icon-btn" type="button" data-del-year="${esc(year)}" aria-label="Supprimer l’année ${esc(year)}" title="Supprimer">✕</button>` : ''}
      </li>`;
  }).join('');
}

function renderActivePanel(yearStudents, yearStats, scopedStats) {
  switch (activeTab) {
    case 'students':
      renderStudentForm(yearStudents);
      renderStudents(yearStudents);
      break;
    case 'subjects':
      renderSubjects();
      break;
    case 'grades':
      renderGrades();
      break;
    case 'data':
      renderClasses();
      renderYears();
      break;
    case 'about':
      break;
    default:
      renderResults(scopedStats, yearStats);
      break;
  }
}

function render() {
  const yearStudents = yearStudentsOf();
  const yearStats = compute(state, yearStudents);
  const scopedStudents = scopedStudentsOf();
  const scopedStats = state.classFilter === 'all' ? yearStats : compute(state, scopedStudents);
  renderYearSelect();
  renderClassChips(yearStudents);
  renderStats(scopedStats);
  renderActivePanel(yearStudents, yearStats, scopedStats);
}

function updateGradeInput() {
  const student = state.students.find((item) => String(item.id) === $('gradeStudent').value);
  const subject = state.subjects.find((item) => String(item.id) === $('gradeSubject').value);
  const config = student && subject ? classSubjectConfig(state, student.class_id, subject.id) : null;
  const scale = config?.scale || normalizeScale(subject?.scale || state.defaultScale);
  $('gradeValue').max = String(scale);
  $('gradeValue').placeholder = `Ex. ${scale === 10 ? '7,5' : '15,5'}`;
  $('gradeLabel').textContent = config?.name ? `Note /${scale} · ${config.name}` : `Note /${scale}`;
  if (Number($('gradeValue').value) > scale) $('gradeValue').value = '';
}

async function refresh() {
  const data = await getAllData(db);
  const schoolSettings = await ensureSchoolSettings(db);
  state = {
    ...state,
    ...data,
    settings: { ...data.settings, ...schoolSettings },
    activeYear: schoolSettings.activeSchoolYear,
  };
  state.classFilter = getStoredClassFilter();
  if (state.classFilter !== 'all'
    && !state.classes.some((klass) => String(klass.id) === String(state.classFilter))) {
    state.classFilter = 'all';
    storeClassFilter('all');
  }
  render();
  appReady = true;
}

function activateTab(name) {
  const target = TABS.includes(name) ? name : 'results';
  activeTab = target;
  document.querySelectorAll('[role="tab"]').forEach((tab) => {
    const active = tab.dataset.tab === target;
    tab.setAttribute('aria-selected', String(active));
    tab.tabIndex = active ? 0 : -1;
  });
  document.querySelectorAll('[role="tabpanel"]').forEach((panel) => {
    panel.hidden = panel.id !== `tab-${target}`;
  });
  document.body.classList.toggle('tab-about', target === 'about');
  if (appReady) render();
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

async function saveClassSubjectForm(form) {
  const classId = Number(form.getAttribute('data-class-id'));
  const subjectId = Number(form.getAttribute('data-save-class-subject'));
  const subject = state.subjects.find((item) => item.id === subjectId);
  const klass = state.classes.find((item) => item.id === classId);
  if (!subject || !klass) {
    msg('Matière ou classe introuvable.', 'err');
    return;
  }
  const name = form.querySelector('input[name="name"]').value.trim();
  const scale = normalizeScale(form.querySelector('select[name="scale"]').value);
  const rawCoefficient = form.querySelector('input[name="coefficient"]').value.replace(',', '.');
  const coefficient = Number.parseFloat(rawCoefficient);
  const rounding = Number(form.querySelector('select[name="rounding"]').value);
  const counts = form.querySelector('input[name="counts"]').checked;
  const active = form.querySelector('input[name="active"]').checked;
  if (!name) {
    msg('Le nom affiché ne peut pas être vide.', 'err');
    return;
  }
  if (!Number.isFinite(coefficient) || coefficient < 0 || coefficient > 100) {
    msg('Le coefficient doit être compris entre 0 et 100.', 'err');
    return;
  }
  const previous = classSubjectConfig(state, classId, subjectId);
  if (previous && scale !== previous.scale) {
    const studentIds = new Set(
      state.students.filter((student) => Number(student.class_id) === classId).map((student) => student.id),
    );
    const affected = state.grades.filter((grade) => (
      Number(grade.subject_id) === subjectId && studentIds.has(Number(grade.student_id))
    )).length;
    const example = scale === 10 ? '15/20 devient 7,5/10' : '7,5/10 devient 15/20';
    if (affected && !confirm(
      `Passer « ${subject.name} » sur ${scale} pour ${klass.name} ? ${affected} note${affected > 1 ? 's' : ''} seront converties (ex. ${example}).`,
    )) {
      render();
      return;
    }
    if (affected) {
      try {
        await convertClassSubjectGrades(db, classId, subjectId, scale / previous.scale);
      } catch (error) {
        msg(`Impossible de convertir les notes : ${error.message}`, 'err');
        return;
      }
    }
  }
  try {
    await saveClassSubject(db, classId, subjectId, {
      name: name === subject.name ? '' : name,
      scale,
      coefficient,
      active,
      counts,
      rounding,
    });
    await refresh();
    msg(`Réglages de ${name} enregistrés pour ${klass.name}.`, 'ok');
  } catch (error) {
    msg(`Impossible d’enregistrer les réglages : ${error.message}`, 'err');
  }
}

async function seed() {
  if (state.students.length || state.subjects.length || state.grades.length) {
    msg('Réinitialisez les données avant de charger la démonstration.', 'err');
    return;
  }
  if (!state.classes.length) {
    msg('Ajoutez au moins une classe avant de charger la démonstration.', 'err');
    return;
  }
  try {
    const byName = (name) => state.classes.find((klass) => klass.name === name);
    const cp1 = byName('CP1') || state.classes[0];
    const cp2 = byName('CP2') || state.classes[0];
    const cm1 = byName('CM1') || state.classes[0];
    const year = state.activeYear;
    await addStudent(db, {
      name: 'Alice', class_id: cp1.id, school_year: year, sex: 'F', birthdate: '2018-03-12',
    });
    await addStudent(db, {
      name: 'Brahim', class_id: cp2.id, school_year: year, sex: 'M', birthdate: '2017-11-04',
    });
    await addStudent(db, {
      name: 'Chloé', class_id: cm1.id, school_year: year, sex: 'F', birthdate: '2015-06-21',
      notes: 'Élève sérieuse, à encourager à l’oral.',
    });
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
    const classId = $('studentClass').value;
    if (!name) return;
    if (!classId) {
      msg('Choisissez une classe avant d’ajouter l’élève.', 'err');
      return;
    }
    const duplicate = state.students.some((student) => (
      studentYear(student) === state.activeYear
      && Number(student.class_id) === Number(classId)
      && student.name.trim().toLowerCase() === name.toLowerCase()
    ));
    if (duplicate) {
      msg('Un élève de cette classe porte déjà ce nom.', 'err');
      return;
    }
    try {
      await addStudent(db, {
        name,
        class_id: Number(classId),
        school_year: state.activeYear,
        sex: $('studentSex').value,
        birthdate: $('studentBirthdate').value,
        notes: $('studentNotes').value,
      });
      $('studentName').value = '';
      $('studentBirthdate').value = '';
      $('studentNotes').value = '';
      await refresh();
      msg('Élève ajouté.', 'ok');
    } catch (error) {
      msg(`Impossible d’ajouter l’élève : ${error.message}`, 'err');
    }
  });

  $('classForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const name = $('className').value.trim();
    if (!name) return;
    try {
      await addClass(db, name);
      $('className').value = '';
      await refresh();
      msg('Classe ajoutée.', 'ok');
    } catch (error) {
      msg(`Impossible d’ajouter la classe : ${error.message}`, 'err');
    }
  });

  $('yearForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const year = $('newYear').value.trim();
    const existed = (state.settings.schoolYears || []).includes(year);
    try {
      await addSchoolYear(db, year);
      $('newYear').value = '';
      await refresh();
      msg(existed ? `Année ${year} ouverte.` : `Année ${year} créée et ouverte.`, 'ok');
    } catch (error) {
      msg(`Impossible d’ajouter l’année : ${error.message}`, 'err');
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
  $('gradeStudent').addEventListener('change', renderGradeSubjectOptions);

  $('gradeForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const studentId = $('gradeStudent').value;
    const subjectId = $('gradeSubject').value;
    const value = Number.parseFloat($('gradeValue').value.replace(',', '.'));
    if (!studentId || !subjectId || Number.isNaN(value)) {
      msg('Choisissez un élève, une matière et saisissez une note.', 'err');
      return;
    }
    const student = state.students.find((item) => String(item.id) === studentId);
    const selectedSubject = state.subjects.find((subject) => String(subject.id) === subjectId);
    const config = student && selectedSubject
      ? classSubjectConfig(state, student.class_id, subjectId)
      : null;
    if (config && !config.active) {
      msg(`Cette matière n’est pas suivie en ${classNameOf(student)}.`, 'err');
      return;
    }
    const max = config?.scale || normalizeScale(selectedSubject?.scale || state.defaultScale);
    if (value < 0 || value > max) {
      msg(`La note doit être comprise entre 0 et ${max}.`, 'err');
      return;
    }
    try {
      await addGrade(db, { student_id: studentId, subject_id: subjectId, value });
      $('gradeValue').value = '';
      gradePage = 1;
      if ($('gradeSearch')) $('gradeSearch').value = '';
      await refresh();
      msg('Note enregistrée.', 'ok');
    } catch (error) {
      msg(`Impossible d’enregistrer la note : ${error.message}`, 'err');
    }
  });

  $('search').addEventListener('input', render);
  $('gradeSearch').addEventListener('input', () => {
    gradePage = 1;
    renderGrades();
  });

  document.body.addEventListener('click', async (event) => {
    const classFilterBtn = event.target.closest('[data-class-filter]');
    const gradePageBtn = event.target.closest('[data-grade-page]');
    const deleteStudentBtn = event.target.closest('[data-del-student]');
    const deleteSubjectBtn = event.target.closest('[data-del-subject]');
    const deleteGradeBtn = event.target.closest('[data-del-grade]');
    const deleteClassBtn = event.target.closest('[data-del-class]');
    const deleteYearBtn = event.target.closest('[data-del-year]');
    const activateYearBtn = event.target.closest('[data-activate-year]');
    const resetClassSubjectBtn = event.target.closest('[data-reset-class-subject]');

    if (gradePageBtn) {
      gradePage += gradePageBtn.getAttribute('data-grade-page') === 'next' ? 1 : -1;
      renderGrades();
      return;
    }
    if (classFilterBtn) {
      state.classFilter = classFilterBtn.getAttribute('data-class-filter');
      storeClassFilter(state.classFilter);
      gradePage = 1;
      $('gradeSearch').value = '';
      if (activeTab === 'subjects' && state.classFilter !== 'all') {
        const select = $('subjectClassSelect');
        if (select) select.value = state.classFilter;
      }
      render();
      return;
    }
    if (deleteStudentBtn && confirm('Supprimer cet élève et ses notes ?')) {
      await deleteStudent(db, deleteStudentBtn.getAttribute('data-del-student'));
      await refresh();
      msg('Élève supprimé.', 'ok');
    }
    if (deleteSubjectBtn && confirm('Supprimer cette matière et ses notes ?')) {
      await deleteSubject(db, deleteSubjectBtn.getAttribute('data-del-subject'));
      await refresh();
      msg('Matière supprimée.', 'ok');
    }
    if (deleteGradeBtn) {
      const gradeId = Number(deleteGradeBtn.getAttribute('data-del-grade'));
      const grade = state.grades.find((item) => item.id === gradeId);
      const student = grade && state.students.find((item) => item.id === grade.student_id);
      const subject = grade && state.subjects.find((item) => item.id === grade.subject_id);
      const label = student && subject ? `la note de ${student.name} en ${subject.name}` : 'cette note';
      if (grade && confirm(`Supprimer ${label} ?`)) {
        await deleteGrade(db, grade.id);
        await refresh();
        msg('Note supprimée.', 'ok');
      }
    }
    if (deleteClassBtn) {
      const classId = Number(deleteClassBtn.getAttribute('data-del-class'));
      const name = classNameById(classId);
      const total = state.students.filter((student) => Number(student.class_id) === classId).length;
      if (total) {
        msg(`La classe ${name} contient encore ${total} élève${total > 1 ? 's' : ''}.`, 'err');
      } else if (confirm(`Supprimer la classe ${name} ?`)) {
        try {
          await deleteClass(db, classId);
          if (String(state.classFilter) === String(classId)) {
            state.classFilter = 'all';
            storeClassFilter('all');
          }
          await refresh();
          msg('Classe supprimée.', 'ok');
        } catch (error) {
          msg(`Impossible de supprimer la classe : ${error.message}`, 'err');
        }
      }
    }
    if (activateYearBtn) {
      await setActiveSchoolYear(db, activateYearBtn.getAttribute('data-activate-year'));
      await refresh();
      msg('Année scolaire ouverte.', 'ok');
    }
    if (deleteYearBtn) {
      const year = deleteYearBtn.getAttribute('data-del-year');
      if (confirm(`Supprimer l’année ${year} ?`)) {
        try {
          await deleteSchoolYear(db, year);
          await refresh();
          msg('Année supprimée.', 'ok');
        } catch (error) {
          msg(`Impossible de supprimer l’année : ${error.message}`, 'err');
        }
      }
    }
    if (resetClassSubjectBtn) {
      const classId = Number(resetClassSubjectBtn.getAttribute('data-class-id'));
      const subjectId = Number(resetClassSubjectBtn.getAttribute('data-reset-class-subject'));
      const subject = state.subjects.find((item) => item.id === subjectId);
      const klass = state.classes.find((item) => item.id === classId);
      if (!subject || !klass) return;
      const previous = classSubjectConfig(state, classId, subjectId);
      const baseScale = normalizeScale(subject.scale);
      const needsConversion = previous && previous.scale !== baseScale;
      const affected = needsConversion
        ? state.grades.filter((grade) => (
          Number(grade.subject_id) === subjectId
          && state.students.some((student) => (
            Number(student.id) === Number(grade.student_id) && Number(student.class_id) === classId
          ))
        )).length
        : 0;
      const example = baseScale === 10 ? '15/20 devient 7,5/10' : '7,5/10 devient 15/20';
      const question = affected
        ? `Réinitialiser « ${subject.name} » pour ${klass.name} ? ${affected} note${affected > 1 ? 's' : ''} seront converties vers le barème par défaut /${baseScale} (ex. ${example}).`
        : `Réinitialiser les réglages de « ${subject.name} » pour ${klass.name} ?`;
      if (confirm(question)) {
        try {
          if (affected) await convertClassSubjectGrades(db, classId, subjectId, baseScale / previous.scale);
          await resetClassSubject(db, classId, subjectId);
          await refresh();
          msg(`Réglages réinitialisés pour ${klass.name}.`, 'ok');
        } catch (error) {
          msg(`Impossible de réinitialiser : ${error.message}`, 'err');
        }
      }
    }
  });

  document.body.addEventListener('submit', async (event) => {
    const form = event.target;
    const saveStudentId = form.getAttribute('data-save-student');
    const saveSubjectId = form.getAttribute('data-save-subject');
    const saveGradeId = form.getAttribute('data-save-grade');
    const saveClassId = form.getAttribute('data-save-class');
    const saveClassSubjectId = form.getAttribute('data-save-class-subject');
    if (!saveStudentId && !saveSubjectId && !saveGradeId && !saveClassId && !saveClassSubjectId) return;
    event.preventDefault();

    if (saveStudentId) {
      const name = form.querySelector('input[name="name"]').value.trim();
      const classId = Number(form.querySelector('select[name="class_id"]').value);
      if (!name) {
        msg('Le nom ne peut pas être vide.', 'err');
        return;
      }
      if (!classId) {
        msg('La classe est requise.', 'err');
        return;
      }
      const student = state.students.find((item) => item.id === Number(saveStudentId));
      if (!student) {
        msg('Élève introuvable.', 'err');
        return;
      }
      const duplicate = state.students.some((item) => (
        item.id !== Number(saveStudentId)
        && studentYear(item) === studentYear(student)
        && Number(item.class_id) === classId
        && item.name.trim().toLowerCase() === name.toLowerCase()
      ));
      if (duplicate) {
        msg('Un élève de cette classe porte déjà ce nom.', 'err');
        return;
      }
      const conversions = Number(student.class_id) === classId
        ? []
        : state.subjects.map((subject) => ({
          subject,
          from: classSubjectConfig(state, student.class_id, subject.id),
          to: classSubjectConfig(state, classId, subject.id),
        })).filter(({ subject, from, to }) => (
          from && to && to.active && from.scale !== to.scale
          && state.grades.some((grade) => (
            Number(grade.student_id) === Number(student.id) && Number(grade.subject_id) === Number(subject.id)
          ))
        ));
      if (conversions.length) {
        const details = conversions
          .map(({ subject, from, to }) => `${subject.name} (/${from.scale} → /${to.scale})`)
          .join(', ');
        if (!confirm(
          `Changer ${student.name} de classe convertit ses notes : ${details}. Continuer ?`,
        )) {
          render();
          return;
        }
      }
      try {
        for (const { subject, from, to } of conversions) {
          await convertStudentGrades(db, student.id, subject.id, to.scale / from.scale);
        }
        await updateStudent(db, saveStudentId, {
          name,
          class_id: classId,
          sex: form.querySelector('select[name="sex"]').value,
          birthdate: form.querySelector('input[name="birthdate"]').value,
          notes: form.querySelector('textarea[name="notes"]').value,
        });
        await refresh();
        msg('Fiche de l’élève mise à jour.', 'ok');
      } catch (error) {
        msg(`Impossible de modifier l’élève : ${error.message}`, 'err');
      }
      return;
    }

    if (saveClassId) {
      const name = form.querySelector('input[name="name"]').value.trim();
      if (!name) {
        msg('Le nom de la classe ne peut pas être vide.', 'err');
        return;
      }
      try {
        await renameClass(db, saveClassId, name);
        await refresh();
        msg('Classe renommée.', 'ok');
      } catch (error) {
        msg(`Impossible de renommer la classe : ${error.message}`, 'err');
      }
      return;
    }

    if (saveClassSubjectId) {
      await saveClassSubjectForm(form);
      return;
    }

    if (saveSubjectId) {
      const name = form.querySelector('input[name="name"]').value.trim();
      if (!name) {
        msg('Le nom de la matière ne peut pas être vide.', 'err');
        return;
      }
      const duplicate = state.subjects.some((subject) => (
        subject.id !== Number(saveSubjectId) && subject.name.trim().toLowerCase() === name.toLowerCase()
      ));
      if (duplicate) {
        msg('Une matière porte déjà ce nom.', 'err');
        return;
      }
      try {
        await updateSubjectName(db, saveSubjectId, name);
        await refresh();
        msg('Nom de la matière mis à jour.', 'ok');
      } catch (error) {
        msg(`Impossible de renommer la matière : ${error.message}`, 'err');
      }
      return;
    }

    const gradeId = Number(saveGradeId);
    const grade = state.grades.find((item) => item.id === gradeId);
    if (!grade) {
      msg('Note introuvable.', 'err');
      return;
    }
    const subject = state.subjects.find((item) => item.id === grade.subject_id);
    const student = state.students.find((item) => item.id === Number(grade.student_id));
    const config = student ? classSubjectConfig(state, student.class_id, grade.subject_id) : null;
    const max = config?.scale || normalizeScale(subject?.scale || state.defaultScale);
    const raw = form.querySelector('input[name="value"]').value.replace(',', '.');
    const value = Number.parseFloat(raw);
    if (Number.isNaN(value) || value < 0 || value > max) {
      msg(`La note doit être comprise entre 0 et ${max}.`, 'err');
      return;
    }
    try {
      await updateGrade(db, gradeId, value);
      await refresh();
      msg('Note mise à jour.', 'ok');
    } catch (error) {
      msg(`Impossible de modifier la note : ${error.message}`, 'err');
    }
  });

  document.body.addEventListener('change', async (event) => {
    if (event.target.id === 'schoolYearSelect') {
      await setActiveSchoolYear(db, event.target.value);
      gradePage = 1;
      $('gradeSearch').value = '';
      await refresh();
      msg(`Année ${event.target.value} ouverte.`, 'ok');
      return;
    }
    if (event.target.id === 'subjectClassSelect') {
      renderClassSubjects();
    }
  });

  $('exportExcelBtn').addEventListener('click', () => {
    const scoped = scopedStudentsOf();
    if (!scoped.length) {
      msg('Aucun élève à exporter dans cette sélection.', 'err');
      return;
    }
    const ids = new Set(scoped.map((student) => student.id));
    const exportState = {
      ...state,
      students: scoped,
      grades: state.grades.filter((grade) => ids.has(grade.student_id)),
      scopeLabel: state.classFilter === 'all' ? 'Toute l’école' : classNameById(state.classFilter),
    };
    handleExport(
      () => exportResultsExcel(exportState, compute(exportState, exportState.students)),
      'Export Excel généré.'
    );
  });

  $('resetBtn').addEventListener('click', async () => {
    if (!confirm('Supprimer définitivement tous les élèves, matières et notes ? Les classes et les années sont conservées.')) return;
    await clearAll(db);
    await refresh();
    msg('Élèves, matières et notes supprimés.', 'ok');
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
  if (window.GDN_DESKTOP) {
    el.textContent = 'Données locales';
    el.className = 'pill online';
    return;
  }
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
  state.classFilter = getStoredClassFilter();
  state.activeYear = currentSchoolYear();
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
  // Dans l'APK et l'application de bureau, les fichiers sont déjà embarqués :
  // pas de Service Worker.
  if (!window.Capacitor?.isNativePlatform?.() && !window.GDN_DESKTOP) await registerSW();
})();
