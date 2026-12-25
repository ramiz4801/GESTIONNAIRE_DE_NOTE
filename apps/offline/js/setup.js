/* Assistant de première configuration (dialogue en 3 étapes).
 *
 * L'assistant modifie réellement les données seulement à la dernière étape,
 * via `services/setup-service.js`. La logique de validation reste dans
 * `domain/setup.js`. */

import {
  DEFAULT_SETUP_SUBJECTS,
  normalizeSetupSubjects,
  validateSetupYear,
} from './domain/setup.js';
import { applySetup } from './services/setup-service.js';
import { formatBirthdate, parseBirthdate } from './domain/birthdate.js';
import { UNASSIGNED_CLASS_ID } from './domain/school.js';

const SETUP_STORAGE_KEY = 'gdn-setup-complete';
const TOTAL_STEPS = 3;
const STEP_LABELS = ['Année et classes', 'Matières par défaut', 'Premier élève'];

function esc(value = '') {
  return String(value).replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[char]));
}

export function isSetupDone() {
  try {
    return localStorage.getItem(SETUP_STORAGE_KEY) === '1';
  } catch (_) {
    return false;
  }
}

export function markSetupDone() {
  try {
    localStorage.setItem(SETUP_STORAGE_KEY, '1');
  } catch (_) {
    // Stockage local indisponible : l'assistant restera proposé au vide uniquement.
  }
}

/** Vrai si l'assistant doit s'ouvrir automatiquement au lancement. */
export function needsSetup(state) {
  if (isSetupDone()) return false;
  return !(state.students.length || state.subjects.length || state.grades.length);
}

export function openSetupWizard({ store, onFinished, onSkipped } = {}) {
  const root = document.getElementById('setupWizard');
  if (!root || !store?.db) return;

  const state = store.state;
  const selectable = state.classes
    .filter((klass) => Number(klass.id) !== UNASSIGNED_CLASS_ID)
    .sort((a, b) => (a.order ?? 999) - (b.order ?? 999) || a.name.localeCompare(b.name, 'fr'));
  const studentCounts = new Map();
  for (const student of state.students) {
    const classId = Number(student.class_id);
    studentCounts.set(classId, (studentCounts.get(classId) || 0) + 1);
  }
  const protectedIds = new Set(
    selectable
      .filter((klass) => (studentCounts.get(Number(klass.id)) || 0) > 0)
      .map((klass) => Number(klass.id)),
  );

  const draft = {
    step: 0,
    year: state.activeYear || '',
    checkedIds: new Set(selectable.map((klass) => Number(klass.id))),
    newClassNames: [],
    subjects: DEFAULT_SETUP_SUBJECTS.map((subject) => ({
      enabled: true,
      name: subject.name,
      scale: subject.scale,
      coefficient: subject.coefficient,
    })),
    student: { name: '', className: '', sex: '', birthdate: '', birthplace: '', notes: '' },
  };

  const stepsEl = root.querySelector('#wizardSteps');
  const bodyEl = root.querySelector('#wizardBody');
  const errorEl = root.querySelector('#wizardError');
  const prevBtn = root.querySelector('#wizardPrevBtn');
  const nextBtn = root.querySelector('#wizardNextBtn');
  const skipBtn = root.querySelector('#wizardSkipBtn');
  const closeBtn = root.querySelector('#wizardCloseBtn');

  const controller = new AbortController();
  const signal = controller.signal;
  const previousFocus = document.activeElement;
  const shell = document.querySelector('.app-shell');
  const header = document.querySelector('.app-header');
  let busy = false;
  let closed = false;

  function showError(message) {
    if (!errorEl) return;
    if (!message) {
      errorEl.hidden = true;
      errorEl.textContent = '';
      return;
    }
    errorEl.textContent = message;
    errorEl.hidden = false;
  }

  function showErrorFrom(error) {
    showError(error?.message || String(error));
  }

  function finalClassNames() {
    const names = selectable
      .filter((klass) => draft.checkedIds.has(Number(klass.id)) || protectedIds.has(Number(klass.id)))
      .map((klass) => klass.name);
    for (const name of draft.newClassNames) {
      if (!names.some((existing) => existing.toLowerCase() === name.toLowerCase())) names.push(name);
    }
    return names;
  }

  function addDraftClass(raw) {
    const name = String(raw ?? '').trim().replace(/\s+/g, ' ');
    if (!name) return false;
    if (name.length > 30) {
      throw new Error('Le nom de la classe est trop long (30 caractères maximum).');
    }
    const key = name.toLowerCase();
    if (selectable.some((klass) => klass.name.trim().toLowerCase() === key)) {
      throw new Error(`La classe « ${name} » existe déjà.`);
    }
    if (draft.newClassNames.some((existing) => existing.toLowerCase() === key)) {
      throw new Error(`La classe « ${name} » est déjà ajoutée.`);
    }
    draft.newClassNames.push(name);
    return true;
  }

  function syncStep0({ includePendingClass = false } = {}) {
    const yearInput = root.querySelector('#setupYear');
    if (yearInput) draft.year = yearInput.value.trim();
    const checked = new Set();
    root.querySelectorAll('input[name="setupClass"]').forEach((input) => {
      if (input.checked || input.disabled) checked.add(Number(input.value));
    });
    for (const id of protectedIds) checked.add(id);
    draft.checkedIds = checked;
    if (includePendingClass) {
      const newInput = root.querySelector('#setupNewClass');
      const raw = newInput?.value.trim();
      if (raw) {
        addDraftClass(raw);
        if (newInput) newInput.value = '';
      }
    }
  }

  function validateStep0() {
    validateSetupYear(draft.year);
    if (!finalClassNames().length) {
      throw new Error('Sélectionnez ou créez au moins une classe.');
    }
  }

  function syncStep1() {
    const rows = [...root.querySelectorAll('.setup-subject-row')];
    draft.subjects = rows.map((row) => ({
      enabled: Boolean(row.querySelector('[data-setup-subject-enabled]')?.checked),
      name: row.querySelector('[data-setup-subject-name]')?.value || '',
      scale: Number(row.querySelector('[data-setup-subject-scale]')?.value),
      coefficient: row.querySelector('[data-setup-subject-coefficient]')?.value ?? '',
    }));
  }

  function syncStep2() {
    const name = root.querySelector('#setupStudentName')?.value.trim() || '';
    const className = root.querySelector('#setupStudentClass')?.value || '';
    const sex = root.querySelector('#setupStudentSex')?.value || '';
    const rawBirthdate = root.querySelector('#setupStudentBirthdate')?.value || '';
    const birthplace = root.querySelector('#setupStudentBirthplace')?.value.trim() || '';
    const notes = root.querySelector('#setupStudentNotes')?.value || '';
    if (!name) {
      draft.student = { name: '', className: '', sex: '', birthdate: '', birthplace: '', notes: '' };
      return;
    }
    if (!className) throw new Error('Choisissez la classe du premier élève.');
    if (birthplace.length > 100) {
      throw new Error('Le lieu de naissance est trop long (100 caractères maximum).');
    }
    let birthdate = '';
    if (rawBirthdate.trim()) {
      const parsed = parseBirthdate(rawBirthdate);
      if (!parsed.ok) throw new Error(parsed.message);
      birthdate = parsed.iso || '';
    }
    draft.student = { name, className, sex, birthdate, birthplace, notes };
  }

  function renderSteps() {
    stepsEl.innerHTML = STEP_LABELS.map((label, index) => {
      const stateClass = index === draft.step ? ' is-current' : (index < draft.step ? ' is-done' : '');
      const current = index === draft.step ? ' aria-current="step"' : '';
      return `<li class="${stateClass.trim()}"${current}>
        <span class="wizard-step-num">${index + 1}</span>
        <span>${esc(label)}</span>
      </li>`;
    }).join('');
  }

  function renderStep0() {
    const classCards = selectable.map((klass) => {
      const id = Number(klass.id);
      const locked = protectedIds.has(id);
      const count = studentCounts.get(id) || 0;
      const checked = locked || draft.checkedIds.has(id);
      const detail = locked
        ? `${count} élève${count > 1 ? 's' : ''} — conservée`
        : 'Classe de l’école';
      return `<label class="setup-check${locked ? ' is-locked' : ''}">
        <input type="checkbox" name="setupClass" value="${id}"${checked ? ' checked' : ''}${locked ? ' disabled' : ''}>
        <span><strong>${esc(klass.name)}</strong><small>${detail}</small></span>
      </label>`;
    }).join('');

    bodyEl.innerHTML = `<div class="wizard-panel">
      <h3 tabindex="-1">Année scolaire et classes</h3>
      <p class="card-text">Choisissez l’année à ouvrir, puis les classes de votre école. Décochez celles dont vous n’avez pas besoin : les classes qui contiennent déjà des élèves sont toujours conservées.</p>
      <div class="field">
        <label for="setupYear">Année scolaire</label>
        <input id="setupYear" type="text" inputmode="numeric" maxlength="9" placeholder="2026-2027" value="${esc(draft.year)}" autocomplete="off">
        <span class="field-hint">Format : 2026-2027 (deux années consécutives, de septembre à août).</span>
      </div>
      <fieldset class="setup-fieldset">
        <legend>Classes de l’école</legend>
        <div class="setup-class-grid">
          ${classCards || '<p class="empty">Aucune classe existante : ajoutez-en une ci-dessous.</p>'}
        </div>
      </fieldset>
      <div class="field">
        <label for="setupNewClass">Ajouter une classe</label>
        <div class="inline-add setup-class-add">
          <input id="setupNewClass" maxlength="30" placeholder="Ex. CE2" autocomplete="off">
          <button id="addSetupClassBtn" class="btn btn-soft" type="button">Ajouter</button>
        </div>
        ${draft.newClassNames.length ? `<ul class="wizard-tags">${draft.newClassNames.map((name, index) => `<li>
          <span>${esc(name)}</span>
          <button type="button" class="icon-btn edit" data-remove-setup-class="${index}" aria-label="Retirer ${esc(name)}" title="Retirer">✕</button>
        </li>`).join('')}</ul>` : ''}
      </div>
    </div>`;
  }

  function renderStep1() {
    const rows = draft.subjects.map((row, index) => `<div class="setup-subject-row${row.enabled === false ? ' is-off' : ''}">
      <label class="setup-enable" title="Inclure cette matière">
        <input type="checkbox" data-setup-subject-enabled${row.enabled !== false ? ' checked' : ''} aria-label="Inclure la matière ${index + 1}">
      </label>
      <input data-setup-subject-name value="${esc(row.name)}" maxlength="100" placeholder="Nom de la matière" aria-label="Nom de la matière ${index + 1}">
      <select data-setup-subject-scale aria-label="Barème de la matière ${index + 1}">
        <option value="20"${Number(row.scale) !== 10 ? ' selected' : ''}>/20</option>
        <option value="10"${Number(row.scale) === 10 ? ' selected' : ''}>/10</option>
      </select>
      <input data-setup-subject-coefficient type="number" min="0" max="100" step="0.1" inputmode="decimal" value="${esc(row.coefficient)}" placeholder="Coef." aria-label="Coefficient de la matière ${index + 1}">
      <button type="button" class="icon-btn" data-remove-setup-subject="${index}" aria-label="Supprimer la matière ${index + 1}" title="Supprimer">✕</button>
    </div>`).join('');

    bodyEl.innerHTML = `<div class="wizard-panel">
      <h3 tabindex="-1">Matières et barèmes par défaut</h3>
      <p class="card-text">Ces matières seront créées dans chaque classe retenue. Chaque classe garde ses propres barème et coefficient, modifiables plus tard dans l’onglet Matières.</p>
      <div class="setup-subject-head" aria-hidden="true"><span></span><span>Matière</span><span>Barème</span><span>Coef.</span><span></span></div>
      <div class="setup-subject-list">${rows || '<p class="empty">Aucune matière par défaut : vous pourrez en ajouter plus tard dans l’onglet Matières.</p>'}</div>
      <div><button id="addSetupSubjectBtn" class="btn btn-soft btn-sm" type="button">+ Ajouter une matière</button></div>
    </div>`;
  }

  function renderStep2() {
    const names = finalClassNames();
    if (!names.includes(draft.student.className)) {
      draft.student.className = names[0] || '';
    }
    const subjectCount = draft.subjects.filter(
      (row) => row.enabled !== false && String(row.name || '').trim(),
    ).length;
    bodyEl.innerHTML = `<div class="wizard-panel">
      <h3 tabindex="-1">Premier élève</h3>
      <p class="card-text">Ajoutez un premier élève pour commencer, ou laissez cette étape vide : vous pourrez l’inscrire plus tard dans l’onglet Élèves.</p>
      <div class="form-grid">
        <div class="field">
          <label for="setupStudentName">Nom et prénom</label>
          <input id="setupStudentName" maxlength="100" placeholder="Ex. Aminata Traoré" value="${esc(draft.student.name)}" autocomplete="off">
        </div>
        <div class="field">
          <label for="setupStudentClass">Classe</label>
          <select id="setupStudentClass"${names.length ? '' : ' disabled'}>
            ${names.length
    ? names.map((name) => `<option value="${esc(name)}"${name === draft.student.className ? ' selected' : ''}>${esc(name)}</option>`).join('')
    : '<option value="">Aucune classe</option>'}
          </select>
        </div>
      </div>
      <div class="form-grid">
        <div class="field">
          <label for="setupStudentSex">Sexe</label>
          <select id="setupStudentSex">
            <option value="">Non précisé</option>
            <option value="F"${draft.student.sex === 'F' ? ' selected' : ''}>Fille</option>
            <option value="M"${draft.student.sex === 'M' ? ' selected' : ''}>Garçon</option>
          </select>
        </div>
        <div class="field">
          <label for="setupStudentBirthdate">Date de naissance</label>
          <input id="setupStudentBirthdate" type="text" inputmode="numeric" data-birthdate placeholder="JJ/MM/AAAA" maxlength="10" autocomplete="off" value="${esc(draft.student.birthdate ? formatBirthdate(draft.student.birthdate) : '')}">
          <span class="field-hint">Format : jour/mois/année, ex. 12/03/2018.</span>
        </div>
      </div>
      <div class="field">
        <label for="setupStudentBirthplace">Lieu de naissance</label>
        <input id="setupStudentBirthplace" type="text" maxlength="100" placeholder="Facultatif : ville, pays…" autocomplete="off" value="${esc(draft.student.birthplace || '')}">
      </div>
      <div class="field">
        <label for="setupStudentNotes">Observations</label>
        <textarea id="setupStudentNotes" rows="2" maxlength="500" placeholder="Facultatif : suivi, remarques…">${esc(draft.student.notes)}</textarea>
      </div>
      <p class="wizard-summary">${names.length} classe${names.length > 1 ? 's' : ''} · ${subjectCount} matière${subjectCount > 1 ? 's' : ''} par classe · ${esc(draft.year || 'année à définir')}</p>
    </div>`;
  }

  function renderChrome() {
    renderSteps();
    if (prevBtn) prevBtn.disabled = busy || draft.step === 0;
    if (nextBtn) {
      nextBtn.disabled = busy;
      nextBtn.textContent = draft.step === TOTAL_STEPS - 1 ? 'Terminer la configuration' : 'Suivant';
    }
    if (skipBtn) skipBtn.disabled = busy;
    if (closeBtn) closeBtn.disabled = busy;
  }

  function renderStep({ focus = true } = {}) {
    renderChrome();
    if (draft.step === 0) renderStep0();
    else if (draft.step === 1) renderStep1();
    else renderStep2();
    if (focus) {
      const heading = bodyEl.querySelector('h3');
      if (heading) heading.focus();
    }
  }

  function closeWizard({ restoreFocus = true } = {}) {
    if (closed) return;
    closed = true;
    controller.abort();
    root.hidden = true;
    document.body.classList.remove('wizard-open');
    if (shell) shell.inert = false;
    if (header) header.inert = false;
    if (restoreFocus && previousFocus instanceof HTMLElement) {
      previousFocus.focus();
    }
  }

  function skip() {
    if (busy) return;
    markSetupDone();
    closeWizard();
    onSkipped?.();
  }

  async function finish() {
    syncStep2();
    const input = {
      schoolYear: draft.year,
      keepClassIds: [...draft.checkedIds],
      newClassNames: draft.newClassNames,
      subjects: draft.subjects,
      student: draft.student.name ? draft.student : null,
    };
    busy = true;
    showError('');
    renderChrome();
    try {
      const summary = await applySetup(store.db, input);
      await store.refresh();
      markSetupDone();
      busy = false;
      closeWizard({ restoreFocus: false });
      onFinished?.(summary);
    } catch (error) {
      busy = false;
      renderChrome();
      throw error;
    }
  }

  async function handleNext() {
    if (busy) return;
    try {
      showError('');
      if (draft.step === 0) {
        syncStep0({ includePendingClass: true });
        validateStep0();
        draft.step = 1;
        renderStep();
      } else if (draft.step === 1) {
        syncStep1();
        normalizeSetupSubjects(draft.subjects);
        draft.step = 2;
        renderStep();
      } else {
        await finish();
      }
    } catch (error) {
      showErrorFrom(error);
    }
  }

  function handlePrev() {
    if (busy || draft.step === 0) return;
    showError('');
    try {
      if (draft.step === 2) {
        try { syncStep2(); } catch (_) { /* retour sans bloquer la correction */ }
      } else if (draft.step === 1) {
        syncStep1();
      }
    } catch (_) {
      // Les valeurs restent modifiables après le retour.
    }
    draft.step -= 1;
    renderStep();
  }

  root.addEventListener('click', (event) => {
    const target = event.target.closest('button');
    if (!target || busy) return;
    if (target.id === 'wizardCloseBtn' || target.id === 'wizardSkipBtn') {
      skip();
      return;
    }
    if (target.id === 'wizardPrevBtn') {
      handlePrev();
      return;
    }
    if (target.id === 'wizardNextBtn') {
      handleNext();
      return;
    }
    if (target.id === 'addSetupClassBtn') {
      try {
        syncStep0();
        const input = root.querySelector('#setupNewClass');
        const value = input?.value.trim() || '';
        if (!value) {
          showError('Saisissez le nom de la classe à ajouter.');
          input?.focus();
          return;
        }
        addDraftClass(value);
        showError('');
        renderStep({ focus: false });
        root.querySelector('#setupNewClass')?.focus();
      } catch (error) {
        showErrorFrom(error);
      }
      return;
    }
    if (target.id === 'addSetupSubjectBtn') {
      try {
        syncStep1();
        draft.subjects.push({ enabled: true, name: '', scale: 20, coefficient: 2 });
        showError('');
        renderStep({ focus: false });
        const names = root.querySelectorAll('[data-setup-subject-name]');
        names[names.length - 1]?.focus();
      } catch (error) {
        showErrorFrom(error);
      }
      return;
    }
    const removeClass = target.closest('[data-remove-setup-class]');
    if (removeClass) {
      try {
        syncStep0();
        draft.newClassNames.splice(Number(removeClass.getAttribute('data-remove-setup-class')), 1);
        showError('');
        renderStep({ focus: false });
      } catch (error) {
        showErrorFrom(error);
      }
      return;
    }
    const removeSubject = target.closest('[data-remove-setup-subject]');
    if (removeSubject) {
      try {
        syncStep1();
        draft.subjects.splice(Number(removeSubject.getAttribute('data-remove-setup-subject')), 1);
        showError('');
        renderStep({ focus: false });
      } catch (error) {
        showErrorFrom(error);
      }
    }
  }, { signal });

  root.addEventListener('change', (event) => {
    const checkbox = event.target.closest('[data-setup-subject-enabled]');
    if (checkbox) {
      const row = checkbox.closest('.setup-subject-row');
      row?.classList.toggle('is-off', !checkbox.checked);
    }
  }, { signal });

  root.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      if (!busy) skip();
      return;
    }
    if (event.key === 'Enter' && event.target.matches('input') && !event.target.matches('#setupNewClass')) {
      event.preventDefault();
      handleNext();
      return;
    }
    if (event.key !== 'Tab') return;
    const focusable = [...root.querySelectorAll('button, input, select, textarea, [tabindex="0"]')]
      .filter((el) => !el.disabled && !el.hidden && el.offsetParent !== null);
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }, { signal });

  root.hidden = false;
  document.body.classList.add('wizard-open');
  if (shell) shell.inert = true;
  if (header) header.inert = true;
  renderStep();
}
