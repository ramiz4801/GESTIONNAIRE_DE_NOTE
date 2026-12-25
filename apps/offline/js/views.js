/* Rendu HTML des écrans. Toutes les fonctions reçoivent l'état en paramètre
 * et ne modifient jamais le stockage : elles se contentent de lire l'état. */

import {
  subjectsForClass,
  subjectForColumn,
  scopeSubjects,
  normalizeScale,
} from './subjects.js';
import { formatBirthdate } from './domain/birthdate.js';
import {
  classNameById,
  classNameOf,
  scopedStudentsOf,
  summarizeStudents,
  sexLabel,
  UNASSIGNED_CLASS_ID,
  yearStudentsOf,
} from './domain/school.js';
import { compute } from './domain/grades.js';

const GRADES_PAGE_SIZE = 100;

const $ = (id) => document.getElementById(id);

export function esc(value = '') {
  return String(value).replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[char]));
}

export function formatValue(value) {
  return value == null ? '—' : Number(value).toFixed(2);
}

function classOptions(state, selected, includeEmpty = false) {
  const options = state.classes.map((item) => (
    `<option value="${item.id}"${Number(selected) === item.id ? ' selected' : ''}>${esc(item.name)}</option>`
  ));
  if (!options.length && includeEmpty) {
    options.push('<option value="">Aucune classe</option>');
  }
  return options.join('');
}

function renderYearSelect(state) {
  const years = [...(state.settings.schoolYears || [])].sort().reverse();
  $('schoolYearSelect').innerHTML = years
    .map((year) => `<option value="${esc(year)}"${year === state.activeYear ? ' selected' : ''}>${esc(year)}</option>`)
    .join('');
  $('schoolYearSelect').value = state.activeYear;
}

function renderClassChips(state, yearStudents) {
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

function renderStats(state, stats) {
  const scoped = scopedStudentsOf(state);
  const filterLabel = state.classFilter === 'all'
    ? 'Moyenne de l’école'
    : `Moyenne ${classNameById(state.classFilter, state)}`;
  $('statClassLabel').textContent = filterLabel;
  $('statClass').textContent = formatValue(stats.classAvg);
  $('statBest').textContent = stats.best
    ? `${stats.best.student.name} · ${formatValue(stats.best.average)}/10`
    : '—';
  $('statWorst').textContent = stats.worst
    ? `${stats.worst.student.name} · ${formatValue(stats.worst.average)}/10`
    : '—';

  const scope = state.classFilter === 'all' ? 'Toute l’école' : classNameById(state.classFilter, state);
  $('scopeSummary').textContent = `${scope} · ${scoped.length} élève${scoped.length > 1 ? 's' : ''}`;
  return stats;
}

function renderStudentForm(state, yearStudents) {
  const previous = $('studentClass').value;
  $('studentClass').innerHTML = classOptions(state, state.classFilter === 'all' ? previous : state.classFilter);
  let wanted = state.classFilter === 'all' ? previous : String(state.classFilter);
  if (!wanted) wanted = state.classes[0] ? String(state.classes[0].id) : '';
  if ([...$('studentClass').options].some((option) => option.value === wanted)) {
    $('studentClass').value = wanted;
  }
  $('studentForm').querySelector('button[type="submit"]').disabled = !state.classes.length;
  $('studentsCount').textContent = String(yearStudents.length);
}

function renderStudents(state) {
  const scoped = scopedStudentsOf(state);
  $('studentsCount').textContent = String(scoped.length);
  $('studentsList').innerHTML = scoped.length
    ? scoped.map((student) => {
        const klass = classNameOf(student, state);
        const details = [
          sexLabel(student.sex),
          student.birthdate ? formatBirthdate(student.birthdate) : '',
          student.birthplace || '',
        ].filter(Boolean).join(' · ');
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
                  <select name="class_id" required>${classOptions(state, student.class_id)}</select>
                </label>
                <label>Sexe
                  <select name="sex">
                    <option value=""${!student.sex ? ' selected' : ''}>Non précisé</option>
                    <option value="F"${student.sex === 'F' ? ' selected' : ''}>Fille</option>
                    <option value="M"${student.sex === 'M' ? ' selected' : ''}>Garçon</option>
                  </select>
                </label>
                <label>Date de naissance
                  <input type="text" name="birthdate" inputmode="numeric" data-birthdate placeholder="JJ/MM/AAAA" maxlength="10" autocomplete="off" value="${esc(student.birthdate ? formatBirthdate(student.birthdate) : '')}" aria-label="Date de naissance de ${esc(student.name)}">
                </label>
                <label>Lieu de naissance
                  <input type="text" name="birthplace" maxlength="100" autocomplete="off" placeholder="Facultatif : ville, pays…" value="${esc(student.birthplace || '')}" aria-label="Lieu de naissance de ${esc(student.name)}">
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
    : `<li class="empty">${yearStudentsOf(state).length ? 'Aucun élève dans cette classe.' : 'Aucun élève pour cette année scolaire.'}</li>`;
}

function formatCoefficient(value) {
  return Number(value).toLocaleString('fr-FR', { maximumFractionDigits: 2 });
}

export function currentSubjectClassId(state) {
  const select = $('subjectClassSelect');
  let wanted = select?.value || '';
  if (!state.classes.some((klass) => String(klass.id) === wanted)) {
    wanted = state.classFilter !== 'all' ? String(state.classFilter) : '';
  }
  if (!state.classes.some((klass) => String(klass.id) === wanted)) {
    wanted = state.classes[0] ? String(state.classes[0].id) : '';
  }
  return wanted;
}

function subjectClassOptions(state, selected) {
  return state.classes
    .map((klass) => `<option value="${klass.id}"${String(selected) === String(klass.id) ? ' selected' : ''}>${esc(klass.name)}</option>`)
    .join('');
}

function roundingOptions(selected) {
  return [
    [0, 'Aucun'],
    [0.25, '0,25 point'],
    [0.5, '0,5 point'],
    [1, '1 point'],
  ].map(([value, label]) => (
    `<option value="${value}"${Number(selected) === value ? ' selected' : ''}>${label}</option>`
  )).join('');
}

function renderSubjects(state) {
  const classId = currentSubjectClassId(state);
  const classItem = state.classes.find((klass) => String(klass.id) === classId);
  const subjects = classItem ? subjectsForClass(state, classId) : [];

  const listSelect = $('subjectClassSelect');
  if (listSelect) {
    listSelect.innerHTML = subjectClassOptions(state, classId) || '<option value="">Aucune classe</option>';
    if (classId) listSelect.value = classId;
  }

  const addClass = $('subjectClass');
  if (addClass) {
    addClass.innerHTML = subjectClassOptions(state, classId) || '<option value="">Aucune classe</option>';
    if (classId) addClass.value = classId;
  }

  $('subjectsCount').textContent = String(subjects.length);
  $('subjectsHint').textContent = classItem
    ? `${subjects.length} matière${subjects.length > 1 ? 's' : ''} pour ${classItem.name}. Une matière n’appartient qu’à cette classe.`
    : 'Ajoutez une classe pour lui rattacher des matières.';

  $('subjectsList').innerHTML = !classItem
    ? '<li class="empty">Aucune classe disponible.</li>'
    : (subjects.length ? subjects.map((subject) => {
      const scale = normalizeScale(subject.scale);
      const details = [`/${scale}`, `coef ${formatCoefficient(subject.coefficient)}`];
      if (subject.counts === false) details.push('hors moyenne');
      if (subject.rounding) details.push(`arrondi ${formatCoefficient(subject.rounding)}`);
      return `
      <li class="subject-row list-item">
        <details class="list-edit">
          <summary>
            <span class="list-main">
              <span>${esc(subject.name)}</span>
              <span class="list-sub">${details.join(' · ')}</span>
            </span>
            <span class="icon-btn edit" aria-hidden="true" title="Modifier">✎</span>
          </summary>
          <form class="edit-form edit-form-subject" data-save-subject="${subject.id}">
            <div class="edit-grid">
              <label>Nom de la matière
                <input name="name" value="${esc(subject.name)}" maxlength="100" required aria-label="Nom de ${esc(subject.name)}">
              </label>
              <label>Classe
                <select name="class_id" required>${subjectClassOptions(state, subject.class_id)}</select>
              </label>
              <label>Barème
                <select name="scale">
                  <option value="10"${scale === 10 ? ' selected' : ''}>Sur 10</option>
                  <option value="20"${scale === 20 ? ' selected' : ''}>Sur 20</option>
                </select>
              </label>
              <label>Coefficient
                <input name="coefficient" type="number" min="0" max="100" step="0.1" value="${subject.coefficient}" inputmode="decimal" aria-label="Coefficient de ${esc(subject.name)}">
              </label>
              <label>Arrondi de la moyenne
                <select name="rounding">${roundingOptions(subject.rounding)}</select>
              </label>
            </div>
            <label class="check-line">
              <input type="checkbox" name="counts"${subject.counts !== false ? ' checked' : ''}> Compte dans la moyenne générale
            </label>
            <div class="form-actions">
              <button class="btn btn-primary btn-sm" type="submit">Enregistrer</button>
            </div>
          </form>
        </details>
        <button class="icon-btn" type="button" data-del-subject="${subject.id}" aria-label="Supprimer ${esc(subject.name)}" title="Supprimer">✕</button>
      </li>`;
    }).join('') : '<li class="empty">Aucune matière pour cette classe. Ajoutez-en une ci-contre.</li>');
}


function availableGradeSubjects(state) {
  const studentId = Number($('gradeStudent').value);
  const student = state.students.find((item) => item.id === studentId);
  return student ? subjectsForClass(state, student.class_id) : [];
}

export function renderGradeSubjectOptions(state) {
  const previous = $('gradeSubject').value;
  const subjects = availableGradeSubjects(state);
  $('gradeSubject').innerHTML = `<option value="">${subjects.length ? 'Choisir une matière' : 'Choisissez d’abord un élève'}</option>`
    + subjects.map((subject) => {
      const scale = normalizeScale(subject.scale);
      return `<option value="${subject.id}">${esc(subject.name)} (/${scale})</option>`;
    }).join('');
  if (subjects.some((subject) => String(subject.id) === previous)) {
    $('gradeSubject').value = previous;
  }
  updateGradeInput(state);
}

export function renderGrades(state, gradePage = 1) {
  const scoped = scopedStudentsOf(state);
  const previousStudent = $('gradeStudent').value;
  $('gradeStudent').innerHTML = scoped.length
    ? '<option value="">Choisir un élève</option>'
      + scoped.map((student) => (
        `<option value="${student.id}">${esc(student.name)} — ${esc(classNameOf(student, state))}</option>`
      )).join('')
    : '<option value="">Aucun élève dans cette sélection</option>';
  if (scoped.some((student) => String(student.id) === previousStudent)) {
    $('gradeStudent').value = previousStudent;
  }

  renderGradeSubjectOptions(state);

  const studentById = new Map(state.students.map((student) => [student.id, student]));
  const subjectById = new Map(state.subjects.map((subject) => [subject.id, subject]));
  const scopedIds = new Set(scoped.map((student) => student.id));
  const subjectLabel = (student, subjectId) => {
    const subject = state.subjects.find((item) => Number(item.id) === Number(subjectId));
    return {
      name: subject?.name || '',
      scale: normalizeScale(subject?.scale),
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
                <span class="list-sub">${esc(classNameOf(student, state))}</span>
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
  return gradePage;
}

function renderResults(state, stats, yearStats) {
  const query = $('search').value.trim().toLowerCase();
  const scoped = scopedStudentsOf(state);
  const columns = scopeSubjects(state, state.classFilter);

  const headers = ['<th>Élève</th>', '<th>Classe</th>']
    .concat(columns.map((column) => {
      const scale = column.scale;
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
          const subject = subjectForColumn(state, student, column);
          const value = subject ? studentStat.perSubject[subject.id] : null;
          if (!subject || value == null) return '<td class="num">—</td>';
          return `<td class="num" title="${esc(subject.name)} : ${value.toFixed(2)}/${subject.scale}">${value.toFixed(2)}</td>`;
        }).join('');
        return `<tr>
          <td>${esc(student.name)}</td>
          <td><span class="class-badge">${esc(classNameOf(student, state))}</span></td>
          ${cells}
          <td class="num"><strong>${studentStat.average != null ? studentStat.average.toFixed(2) : '—'}</strong></td>
          <td class="num">${stats.ranks[student.id] ?? '—'}</td>
        </tr>`;
      }).join('')
    : `<tr><td colspan="${4 + columns.length}" class="empty-cell">${emptyMessage}</td></tr>`;

  const yearStudents = yearStudentsOf(state);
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

function renderClasses(state) {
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

function renderYears(state) {
  const years = [...(state.settings.schoolYears || [])].sort().reverse();
  $('yearsList').innerHTML = years.map((year) => {
    const count = state.students.filter((student) => (student.school_year || state.activeYear) === year).length;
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

function renderBulletinOptions(state) {
  const select = $('bulletinStudentSelect');
  if (!select) return;
  const scoped = scopedStudentsOf(state)
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  const previous = select.value;
  const options = [
    `<option value="">Toute la sélection (${scoped.length} élève${scoped.length > 1 ? 's' : ''})</option>`,
    ...scoped.map((student) => (
      `<option value="${student.id}">${esc(student.name)} — ${esc(classNameOf(student, state))}</option>`
    )),
  ];
  select.innerHTML = options.join('');
  if (scoped.some((student) => String(student.id) === previous)) {
    select.value = previous;
  }
  const button = $('exportBulletinsBtn');
  if (button) button.disabled = !scoped.length;
}

function renderActivePanel(state, activeTab, yearStudents, yearStats, scopedStats, gradePage) {
  switch (activeTab) {
    case 'students':
      renderStudentForm(state, yearStudents);
      renderStudents(state);
      break;
    case 'subjects':
      renderSubjects(state);
      break;
    case 'grades':
      return renderGrades(state, gradePage);
    case 'data':
      renderClasses(state);
      renderYears(state);
      renderBulletinOptions(state);
      break;
    case 'about':
      break;
    default:
      renderResults(state, scopedStats, yearStats);
      break;
  }
  return gradePage;
}

/** Rend l'écran actif et retourne la page courante de la liste des notes. */
export function render(state, activeTab, gradePage) {
  const yearStudents = yearStudentsOf(state);
  const yearStats = compute(state, yearStudents);
  const scopedStudents = scopedStudentsOf(state);
  const scopedStats = state.classFilter === 'all' ? yearStats : compute(state, scopedStudents);
  renderYearSelect(state);
  renderClassChips(state, yearStudents);
  renderStats(state, scopedStats);
  return renderActivePanel(state, activeTab, yearStudents, yearStats, scopedStats, gradePage);
}

export function updateGradeInput(state) {
  const student = state.students.find((item) => String(item.id) === $('gradeStudent').value);
  const subject = state.subjects.find((item) => String(item.id) === $('gradeSubject').value);
  const matches = student && subject && Number(subject.class_id) === Number(student.class_id);
  const scale = matches ? normalizeScale(subject.scale) : normalizeScale(state.defaultScale);
  $('gradeValue').max = String(scale);
  $('gradeValue').placeholder = `Ex. ${scale === 10 ? '7,5' : '15,5'}`;
  $('gradeLabel').textContent = matches ? `Note /${scale} · ${subject.name}` : `Note /${scale}`;
  if (Number($('gradeValue').value) > scale) $('gradeValue').value = '';
}

export function renderGradeOptionsOnly(state) {
  renderGradeSubjectOptions(state);
}
