import {
  addStudent,
  addSubject,
  addGrade,
  deleteStudent,
  deleteSubject,
  clearAll,
  updateGrade,
  deleteGrade,
  addClass,
  renameClass,
  deleteClass,
  setActiveSchoolYear,
  addSchoolYear,
  deleteSchoolYear,
  updateSubject,
  moveStudentWithGrades,
} from './db.js';
import {
  subjectsForClass,
  normalizeScale,
  normalizeSubjectKey,
} from './subjects.js';
import {
  formatBirthdate,
  formatBirthdateInput,
  parseBirthdate,
  birthdateCursorPosition,
} from './domain/birthdate.js';
import {
  classNameById,
  studentYear,
} from './domain/school.js';
import { createStore } from './store.js';
import * as views from './views.js';
import { exportScopedResults, buildExportState } from './services/export-service.js';
import { exportBulletinsPdf } from './services/bulletin-service.js';
import { exportBackupFile, restoreBackupFile } from './services/backup-service.js';
import {
  openSetupWizard,
  needsSetup,
  isSetupDone,
  markSetupDone,
} from './setup.js';
import {
  updateNetworkStatus,
  registerServiceWorker,
  bindInstallPrompt,
  loadVersion,
} from './services/platform.js';

const TABS = ['results', 'students', 'subjects', 'grades', 'data', 'about'];

const store = createStore();
let activeTab = 'results';
let gradePage = 1;
let appReady = false;
let appVersion = '';
let toastTimer = null;
let toastHideTimer = null;

const $ = (id) => document.getElementById(id);

function render() {
  if (!appReady) return;
  gradePage = views.render(store.state, activeTab, gradePage);
  document.querySelectorAll('.list.list-open').forEach((list) => {
    if (!list.querySelector('details[open]')) list.classList.remove('list-open');
  });
}

store.subscribe(() => {
  if (appReady) render();
});

function birthdateFromInput(input) {
  const parsed = parseBirthdate(input ? input.value : '');
  if (!parsed.ok) {
    msg(parsed.message, 'err');
    if (input) input.focus();
    return null;
  }
  if (input) input.value = parsed.iso ? formatBirthdate(parsed.iso) : '';
  return parsed.iso;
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

async function handleAction(task, okMessage, errorLabel = 'l’opération') {
  try {
    await task();
    msg(okMessage, 'ok');
  } catch (error) {
    msg(`Échec de ${errorLabel} : ${error.message}`, 'err');
  }
}

async function saveSubjectForm(form) {
  const state = store.state;
  const db = store.db;
  const id = Number(form.getAttribute('data-save-subject'));
  const subject = state.subjects.find((item) => item.id === id);
  if (!subject) {
    msg('Matière introuvable.', 'err');
    return;
  }
  const name = form.querySelector('input[name="name"]').value.trim();
  const classId = Number(form.querySelector('select[name="class_id"]').value);
  const scale = normalizeScale(form.querySelector('select[name="scale"]').value);
  const rawCoefficient = form.querySelector('input[name="coefficient"]').value.replace(',', '.');
  const coefficient = rawCoefficient === '' ? scale / 10 : Number.parseFloat(rawCoefficient);
  const rounding = Number(form.querySelector('select[name="rounding"]').value);
  const counts = form.querySelector('input[name="counts"]').checked;

  if (!name) {
    msg('Le nom de la matière ne peut pas être vide.', 'err');
    return;
  }
  if (!classId) {
    msg('La classe de la matière est requise.', 'err');
    return;
  }
  if (!Number.isFinite(coefficient) || coefficient < 0 || coefficient > 100) {
    msg('Le coefficient doit être compris entre 0 et 100.', 'err');
    return;
  }
  const duplicate = state.subjects.some((item) => (
    item.id !== id
    && Number(item.class_id) === classId
    && normalizeSubjectKey(item.name) === normalizeSubjectKey(name)
  ));
  if (duplicate) {
    msg('Une matière porte déjà ce nom dans cette classe.', 'err');
    return;
  }

  const grades = state.grades.filter((grade) => Number(grade.subject_id) === id);
  if (classId !== Number(subject.class_id) && grades.length) {
    msg('Cette matière a déjà des notes : sa classe ne peut plus être changée.', 'err');
    return;
  }

  const previousScale = normalizeScale(subject.scale);
  if (scale !== previousScale && grades.length) {
    const example = scale === 10 ? '15/20 devient 7,5/10' : '7,5/10 devient 15/20';
    if (!confirm(
      `Passer « ${subject.name} » sur ${scale} ? ${grades.length} note${grades.length > 1 ? 's' : ''} seront converties (ex. ${example}).`,
    )) {
      render();
      return;
    }
  }

  try {
    await updateSubject(
      db,
      id,
      { name, class_id: classId, scale, coefficient, counts, rounding },
      { gradeFactor: scale !== previousScale ? scale / previousScale : 1 },
    );
    const listSelect = $('subjectClassSelect');
    if (listSelect) listSelect.value = String(classId);
    await store.refresh();
    msg('Matière mise à jour.', 'ok');
  } catch (error) {
    msg(`Impossible d’enregistrer la matière : ${error.message}`, 'err');
  }
}

async function seed() {
  const state = store.state;
  const db = store.db;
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
    const seedClasses = [...new Set([cp1, cp2, cm1])];
    for (const klass of seedClasses) {
      await addSubject(db, { name: 'Mathématiques', class_id: klass.id, scale: 20 });
      await addSubject(db, { name: 'Français', class_id: klass.id, scale: 10 });
      await addSubject(db, { name: 'Histoire-Géographie', class_id: klass.id, scale: 20 });
    }
    await store.refresh();

    const current = store.state;
    const findStudent = (name) => current.students.find((student) => student.name === name);
    const findSubject = (student, name) => (student
      ? subjectsForClass(current, student.class_id).find((subject) => subject.name === name)
      : null);
    const demo = [
      ['Alice', 'Mathématiques', 15], ['Alice', 'Français', 7], ['Alice', 'Histoire-Géographie', 13],
      ['Brahim', 'Mathématiques', 9], ['Brahim', 'Français', 5.5], ['Brahim', 'Histoire-Géographie', 10],
      ['Chloé', 'Mathématiques', 17], ['Chloé', 'Français', 8], ['Chloé', 'Histoire-Géographie', 18],
    ];
    for (const [studentName, subjectName, value] of demo) {
      const student = findStudent(studentName);
      const subject = findSubject(student, subjectName);
      if (student && subject) {
        await addGrade(db, {
          student_id: student.id,
          subject_id: subject.id,
          value,
        });
      }
    }
    await store.refresh();
    msg('Données de démonstration chargées.', 'ok');
  } catch (error) {
    msg(`Impossible de charger la démonstration : ${error.message}`, 'err');
  }
}

function bind() {
  document.addEventListener('toggle', (event) => {
    const details = event.target;
    if (!details || typeof details.matches !== 'function' || !details.matches('details.list-edit')) return;
    const list = details.closest('.list');
    if (list) {
      const hasOpen = [...list.querySelectorAll('details.list-edit')].some((item) => item.open);
      list.classList.toggle('list-open', hasOpen);
    }
    if (details.open) {
      const form = details.querySelector('.edit-form');
      if (form) {
        requestAnimationFrame(() => {
          form.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        });
      }
    }
  }, true);

  document.addEventListener('input', (event) => {
    const input = event.target;
    if (!(input instanceof HTMLInputElement) || !input.matches('input[data-birthdate]')) return;
    const cursor = input.selectionStart ?? input.value.length;
    const { formatted, position } = birthdateCursorPosition(input.value, cursor);
    if (formatted === input.value) return;
    input.value = formatted;
    input.setSelectionRange(position, position);
  });

  document.addEventListener('focusout', (event) => {
    const input = event.target;
    if (!(input instanceof HTMLInputElement) || !input.matches('input[data-birthdate]')) return;
    const parsed = parseBirthdate(input.value);
    if (parsed.ok && parsed.iso) input.value = formatBirthdate(parsed.iso);
  });

  $('studentForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const state = store.state;
    const name = $('studentName').value.trim();
    const classId = $('studentClass').value;
    if (!name) return;
    if (!classId) {
      msg('Choisissez une classe avant d’ajouter l’élève.', 'err');
      return;
    }
    const duplicate = state.students.some((student) => (
      studentYear(student, state) === state.activeYear
      && Number(student.class_id) === Number(classId)
      && student.name.trim().toLowerCase() === name.toLowerCase()
    ));
    if (duplicate) {
      msg('Un élève de cette classe porte déjà ce nom.', 'err');
      return;
    }
    const birthdate = birthdateFromInput($('studentBirthdate'));
    if (birthdate === null) return;
    try {
      await addStudent(store.db, {
        name,
        class_id: Number(classId),
        school_year: state.activeYear,
        sex: $('studentSex').value,
        birthdate,
        notes: $('studentNotes').value,
      });
      $('studentName').value = '';
      $('studentBirthdate').value = '';
      $('studentNotes').value = '';
      await store.refresh();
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
      await addClass(store.db, name);
      $('className').value = '';
      await store.refresh();
      msg('Classe ajoutée.', 'ok');
    } catch (error) {
      msg(`Impossible d’ajouter la classe : ${error.message}`, 'err');
    }
  });

  $('yearForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const year = $('newYear').value.trim();
    const existed = (store.state.settings.schoolYears || []).includes(year);
    try {
      await addSchoolYear(store.db, year);
      $('newYear').value = '';
      await store.refresh();
      msg(existed ? `Année ${year} ouverte.` : `Année ${year} créée et ouverte.`, 'ok');
    } catch (error) {
      msg(`Impossible d’ajouter l’année : ${error.message}`, 'err');
    }
  });

  $('subjectForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const state = store.state;
    const name = $('subjectName').value.trim();
    const classId = Number($('subjectClass').value);
    const scale = normalizeScale($('subjectScale').value);
    const rawCoefficient = $('subjectCoefficient').value.replace(',', '.');
    const coefficient = rawCoefficient === '' ? scale / 10 : Number.parseFloat(rawCoefficient);
    if (!name) return;
    if (!classId) {
      msg('Choisissez la classe de la matière.', 'err');
      return;
    }
    if (!Number.isFinite(coefficient) || coefficient < 0 || coefficient > 100) {
      msg('Le coefficient doit être compris entre 0 et 100.', 'err');
      return;
    }
    const duplicate = state.subjects.some((subject) => (
      Number(subject.class_id) === classId
      && normalizeSubjectKey(subject.name) === normalizeSubjectKey(name)
    ));
    if (duplicate) {
      msg('Une matière porte déjà ce nom dans cette classe.', 'err');
      return;
    }
    try {
      await addSubject(store.db, { name, class_id: classId, scale, coefficient });
      $('subjectName').value = '';
      $('subjectCoefficient').value = '';
      const listSelect = $('subjectClassSelect');
      if (listSelect) listSelect.value = String(classId);
      await store.refresh();
      msg(`Matière ajoutée en ${classNameById(classId, store.state)}.`, 'ok');
    } catch (error) {
      msg(`Impossible d’ajouter la matière : ${error.message}`, 'err');
    }
  });

  $('gradeSubject').addEventListener('change', () => views.updateGradeInput(store.state));
  $('gradeStudent').addEventListener('change', () => views.renderGradeSubjectOptions(store.state));

  $('gradeForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const state = store.state;
    const studentId = $('gradeStudent').value;
    const subjectId = $('gradeSubject').value;
    const value = Number.parseFloat($('gradeValue').value.replace(',', '.'));
    if (!studentId || !subjectId || Number.isNaN(value)) {
      msg('Choisissez un élève, une matière et saisissez une note.', 'err');
      return;
    }
    const student = state.students.find((item) => String(item.id) === studentId);
    const selectedSubject = state.subjects.find((subject) => String(subject.id) === subjectId);
    if (!student || !selectedSubject || Number(selectedSubject.class_id) !== Number(student.class_id)) {
      msg('Cette matière n’appartient pas à la classe de l’élève.', 'err');
      return;
    }
    const max = normalizeScale(selectedSubject.scale);
    if (value < 0 || value > max) {
      msg(`La note doit être comprise entre 0 et ${max}.`, 'err');
      return;
    }
    try {
      await addGrade(store.db, { student_id: studentId, subject_id: subjectId, value });
      $('gradeValue').value = '';
      gradePage = 1;
      if ($('gradeSearch')) $('gradeSearch').value = '';
      await store.refresh();
      msg('Note enregistrée.', 'ok');
    } catch (error) {
      msg(`Impossible d’enregistrer la note : ${error.message}`, 'err');
    }
  });

  $('search').addEventListener('input', render);
  $('gradeSearch').addEventListener('input', () => {
    gradePage = 1;
    gradePage = views.renderGrades(store.state, gradePage);
  });

  document.body.addEventListener('click', async (event) => {
    const state = store.state;
    const db = store.db;
    const classFilterBtn = event.target.closest('[data-class-filter]');
    const gradePageBtn = event.target.closest('[data-grade-page]');
    const deleteStudentBtn = event.target.closest('[data-del-student]');
    const deleteSubjectBtn = event.target.closest('[data-del-subject]');
    const deleteGradeBtn = event.target.closest('[data-del-grade]');
    const deleteClassBtn = event.target.closest('[data-del-class]');
    const deleteYearBtn = event.target.closest('[data-del-year]');
    const activateYearBtn = event.target.closest('[data-activate-year]');

    if (gradePageBtn) {
      gradePage += gradePageBtn.getAttribute('data-grade-page') === 'next' ? 1 : -1;
      gradePage = views.renderGrades(state, gradePage);
      return;
    }
    if (classFilterBtn) {
      gradePage = 1;
      $('gradeSearch').value = '';
      const classFilter = classFilterBtn.getAttribute('data-class-filter');
      if (activeTab === 'subjects' && classFilter !== 'all') {
        const select = $('subjectClassSelect');
        if (select) select.value = classFilter;
      }
      store.patch({ classFilter });
      return;
    }
    if (deleteStudentBtn && confirm('Supprimer cet élève et ses notes ?')) {
      await deleteStudent(db, deleteStudentBtn.getAttribute('data-del-student'));
      await store.refresh();
      msg('Élève supprimé.', 'ok');
    }
    if (deleteSubjectBtn) {
      const subjectId = Number(deleteSubjectBtn.getAttribute('data-del-subject'));
      const subject = state.subjects.find((item) => item.id === subjectId);
      const label = subject
        ? `« ${subject.name} » (${classNameById(subject.class_id, state)})`
        : 'cette matière';
      if (confirm(`Supprimer ${label} et ses notes ?`)) {
        await deleteSubject(db, subjectId);
        await store.refresh();
        msg('Matière supprimée.', 'ok');
      }
    }
    if (deleteGradeBtn) {
      const gradeId = Number(deleteGradeBtn.getAttribute('data-del-grade'));
      const grade = state.grades.find((item) => item.id === gradeId);
      const student = grade && state.students.find((item) => item.id === grade.student_id);
      const subject = grade && state.subjects.find((item) => item.id === grade.subject_id);
      const label = student && subject ? `la note de ${student.name} en ${subject.name}` : 'cette note';
      if (grade && confirm(`Supprimer ${label} ?`)) {
        await deleteGrade(db, grade.id);
        await store.refresh();
        msg('Note supprimée.', 'ok');
      }
    }
    if (deleteClassBtn) {
      const classId = Number(deleteClassBtn.getAttribute('data-del-class'));
      const name = classNameById(classId, state);
      const total = state.students.filter((student) => Number(student.class_id) === classId).length;
      if (total) {
        msg(`La classe ${name} contient encore ${total} élève${total > 1 ? 's' : ''}.`, 'err');
      } else if (confirm(`Supprimer la classe ${name} ?`)) {
        try {
          await deleteClass(db, classId);
          await store.refresh();
          msg('Classe supprimée.', 'ok');
        } catch (error) {
          msg(`Impossible de supprimer la classe : ${error.message}`, 'err');
        }
      }
    }
    if (activateYearBtn) {
      await setActiveSchoolYear(db, activateYearBtn.getAttribute('data-activate-year'));
      await store.refresh();
      msg('Année scolaire ouverte.', 'ok');
    }
    if (deleteYearBtn) {
      const year = deleteYearBtn.getAttribute('data-del-year');
      if (confirm(`Supprimer l’année ${year} ?`)) {
        try {
          await deleteSchoolYear(db, year);
          await store.refresh();
          msg('Année supprimée.', 'ok');
        } catch (error) {
          msg(`Impossible de supprimer l’année : ${error.message}`, 'err');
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
    if (!saveStudentId && !saveSubjectId && !saveGradeId && !saveClassId) return;
    event.preventDefault();
    const state = store.state;
    const db = store.db;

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
        && studentYear(item, state) === studentYear(student, state)
        && Number(item.class_id) === classId
        && item.name.trim().toLowerCase() === name.toLowerCase()
      ));
      if (duplicate) {
        msg('Un élève de cette classe porte déjà ce nom.', 'err');
        return;
      }
      const birthdate = birthdateFromInput(form.querySelector('input[name="birthdate"]'));
      if (birthdate === null) return;
      const classChanged = Number(student.class_id) !== classId;
      let plans = [];
      if (classChanged) {
        const sources = [...new Set(
          state.grades
            .filter((grade) => Number(grade.student_id) === Number(student.id))
            .map((grade) => Number(grade.subject_id)),
        )]
          .map((subjectId) => state.subjects.find((subject) => Number(subject.id) === subjectId))
          .filter(Boolean);
        const targetByName = new Map(
          subjectsForClass(state, classId)
            .map((subject) => [normalizeSubjectKey(subject.name), subject]),
        );
        const planned = new Map();
        plans = sources.map((source) => {
          const key = normalizeSubjectKey(source.name);
          let target = targetByName.get(key) || planned.get(key);
          if (!target) {
            target = {
              ...source,
              id: null,
              class_id: classId,
              created: true,
            };
            planned.set(key, target);
          }
          return {
            source,
            target,
            created: !target.id,
            factor: normalizeScale(target.scale) / normalizeScale(source.scale),
          };
        });
      }
      if (plans.length) {
        const movedTo = classNameById(classId, state);
        const details = plans
          .map(({ source, target, created }) => {
            if (created) return `${source.name} (créée en ${movedTo} /${target.scale})`;
            if (source.scale !== target.scale) return `${source.name} (/${source.scale} → /${target.scale})`;
            return `${source.name} (rattachée à ${movedTo})`;
          })
          .join(', ');
        if (!confirm(
          `Changer ${student.name} de classe adapte ses notes : ${details}. Continuer ?`,
        )) {
          render();
          return;
        }
      }
      try {
        await moveStudentWithGrades(db, student.id, {
          name,
          class_id: classId,
          sex: form.querySelector('select[name="sex"]').value,
          birthdate,
          notes: form.querySelector('textarea[name="notes"]').value,
        }, plans);
        await store.refresh();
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
        await store.refresh();
        msg('Classe renommée.', 'ok');
      } catch (error) {
        msg(`Impossible de renommer la classe : ${error.message}`, 'err');
      }
      return;
    }

    if (saveSubjectId) {
      await saveSubjectForm(form);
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
    if (!subject || !student || Number(subject.class_id) !== Number(student.class_id)) {
      msg('Cette matière n’appartient pas à la classe de l’élève.', 'err');
      return;
    }
    const max = normalizeScale(subject.scale);
    const raw = form.querySelector('input[name="value"]').value.replace(',', '.');
    const value = Number.parseFloat(raw);
    if (Number.isNaN(value) || value < 0 || value > max) {
      msg(`La note doit être comprise entre 0 et ${max}.`, 'err');
      return;
    }
    try {
      await updateGrade(db, gradeId, value);
      await store.refresh();
      msg('Note mise à jour.', 'ok');
    } catch (error) {
      msg(`Impossible de modifier la note : ${error.message}`, 'err');
    }
  });

  document.body.addEventListener('change', async (event) => {
    if (event.target.id === 'schoolYearSelect') {
      await setActiveSchoolYear(store.db, event.target.value);
      gradePage = 1;
      $('gradeSearch').value = '';
      await store.refresh();
      msg(`Année ${event.target.value} ouverte.`, 'ok');
      return;
    }
    if (event.target.id === 'subjectClassSelect') {
      render();
    }
  });

  $('exportExcelBtn').addEventListener('click', () => {
    if (!buildExportState(store.state)) {
      msg('Aucun élève à exporter dans cette sélection.', 'err');
      return;
    }
    handleAction(
      () => exportScopedResults(store.state),
      'Export Excel généré.',
      'l’export Excel',
    );
  });

  $('exportBulletinsBtn')?.addEventListener('click', () => {
    const studentId = $('bulletinStudentSelect')?.value || null;
    handleAction(
      () => exportBulletinsPdf(store.state, { studentId }),
      'Bulletins PDF générés.',
      'la génération des bulletins',
    );
  });

  $('setupWizardBtn')?.addEventListener('click', () => launchSetupWizard());

  $('exportBackupBtn')?.addEventListener('click', () => {
    handleAction(
      () => exportBackupFile(store.db, { version: appVersion }),
      'Sauvegarde JSON générée.',
      'la sauvegarde',
    );
  });

  $('importBackupBtn')?.addEventListener('click', () => {
    if (!confirm('Remplacer toutes les données par une sauvegarde JSON ? Les données actuelles seront perdues.')) return;
    $('importBackupInput')?.click();
  });

  $('importBackupInput')?.addEventListener('change', async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      await restoreBackupFile(store.db, file);
      markSetupDone();
      gradePage = 1;
      if ($('gradeSearch')) $('gradeSearch').value = '';
      await store.refresh();
      msg('Sauvegarde restaurée.', 'ok');
    } catch (error) {
      msg(`Restauration impossible : ${error.message}`, 'err');
    }
  });

  $('resetBtn').addEventListener('click', async () => {
    if (!confirm('Supprimer définitivement tous les élèves, matières et notes ? Les classes et les années sont conservées.')) return;
    await clearAll(store.db);
    await store.refresh();
    msg('Élèves, matières et notes supprimés.', 'ok');
  });

  $('seedBtn').addEventListener('click', seed);

  window.addEventListener('online', () => updateNetworkStatus($('netStatus')));
  window.addEventListener('offline', () => updateNetworkStatus($('netStatus')));
  updateNetworkStatus($('netStatus'));
  bindInstallPrompt($('installBtn'));
}

async function displayVersion() {
  const version = await loadVersion();
  appVersion = version.versionName || '';
  const el = $('appVersion');
  if (el) {
    el.textContent = version.versionCode
      ? `${version.versionName} (build ${version.versionCode})`
      : version.versionName || '—';
  }
}

function launchSetupWizard() {
  openSetupWizard({
    store,
    onFinished(summary) {
      const parts = [];
      if (summary.createdStudent) parts.push(`élève « ${summary.createdStudent} » ajouté`);
      if (summary.createdSubjects) {
        parts.push(`${summary.createdSubjects} matière${summary.createdSubjects > 1 ? 's' : ''} créée${summary.createdSubjects > 1 ? 's' : ''}`);
      }
      if (summary.createdClasses) {
        parts.push(`${summary.createdClasses} classe${summary.createdClasses > 1 ? 's' : ''} ajoutée${summary.createdClasses > 1 ? 's' : ''}`);
      }
      msg(`Configuration terminée${parts.length ? ` : ${parts.join(', ')}` : ''}.`, 'ok');
      activateTab(summary.createdStudent ? 'results' : 'students');
    },
    onSkipped() {
      msg('Assistant de configuration fermé.', '');
    },
  });
}

(async function init() {
  try {
    await store.init();
    await displayVersion();
    appReady = true;
    bind();
    setupTabs();
    render();
    if (needsSetup(store.state)) {
      launchSetupWizard();
    } else if (!isSetupDone()) {
      markSetupDone();
    }
  } catch (error) {
    msg(`Impossible d’ouvrir le stockage local : ${error.message}`, 'err');
    return;
  }
  // Dans l'APK et l'application de bureau, les fichiers sont déjà embarqués :
  // le Service Worker n'est enregistré que dans le navigateur (PWA).
  await registerServiceWorker();
})();
