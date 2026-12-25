import { test, expect } from '@playwright/test';

async function openFreshApp(page) {
  await page.goto('/');
  await expect(page.locator('#bootError')).toBeHidden();
  await expect(page.locator('#setupWizard')).toBeVisible();
}

async function skipWizard(page) {
  await page.locator('#wizardSkipBtn').click();
  await expect(page.locator('#setupWizard')).toBeHidden();
}

async function addStudent(page, name, className = 'CP1', birthplace = '') {
  await page.locator('#tab-btn-students').click();
  await page.locator('#studentName').fill(name);
  await page.locator('#studentClass').selectOption({ label: className });
  if (birthplace) await page.locator('#studentBirthplace').fill(birthplace);
  await page.locator('#studentForm button[type="submit"]').click();
  await expect(page.locator('#toast')).toContainText('Élève ajouté.');
  await expect(page.locator('#studentsList')).toContainText(name);
}

test('assistant de première configuration : classes, matières, premier élève et persistance', async ({ page }) => {
  await openFreshApp(page);
  await expect(page.locator('#wizardTitle')).toHaveText('Bienvenue dans Gestionnaire de Notes');
  await expect(page.locator('#setupYear')).toHaveValue(/^\d{4}-\d{4}$/);

  // Étape 1 : année, classes conservées et nouvelle classe.
  await page.locator('#setupYear').fill('2026-2027');
  for (const id of [2, 3, 4, 5, 6]) {
    await page.locator(`input[name="setupClass"][value="${id}"]`).uncheck();
  }
  await expect(page.locator('input[name="setupClass"][value="1"]')).toBeChecked();
  await page.locator('#setupNewClass').fill('CE3');
  await page.locator('#addSetupClassBtn').click();
  await expect(page.locator('.wizard-tags')).toContainText('CE3');
  await page.locator('#wizardNextBtn').click();
  await expect(page.locator('#wizardBody h3')).toContainText('Matières et barèmes par défaut');

  // Étape 2 : ajout d'une matière personnalisée.
  await page.locator('#addSetupSubjectBtn').click();
  const newSubject = page.locator('.setup-subject-row').last();
  await newSubject.locator('[data-setup-subject-name]').fill('Anglais');
  await newSubject.locator('[data-setup-subject-scale]').selectOption('20');
  await newSubject.locator('[data-setup-subject-coefficient]').fill('1.5');
  await page.locator('#wizardNextBtn').click();
  await expect(page.locator('#wizardBody h3')).toContainText('Premier élève');
  await expect(page.locator('.wizard-summary')).toContainText('2 classes');
  await expect(page.locator('.wizard-summary')).toContainText('4 matières');

  // Étape 3 : premier élève puis finalisation atomique.
  await page.locator('#setupStudentName').fill('Aminata Traoré');
  await page.locator('#setupStudentClass').selectOption({ label: 'CP1' });
  await page.locator('#setupStudentSex').selectOption('F');
  await page.locator('#setupStudentBirthdate').fill('12/03/2018');
  await page.locator('#setupStudentBirthplace').fill('Bamako');
  await page.locator('#wizardNextBtn').click();

  await expect(page.locator('#setupWizard')).toBeHidden();
  await expect(page.locator('#toast')).toContainText('Configuration terminée');
  await expect(page.locator('#toast')).toContainText('Aminata Traoré');
  await expect(page.locator('#tbody')).toContainText('Aminata Traoré');
  await expect(page.locator('#tbody')).toContainText('CP1');
  await expect(page.locator('#theadRow')).toContainText('Mathématiques');
  await expect(page.locator('#theadRow')).toContainText('Anglais');
  await expect(page.locator('#classSummaryBody')).toContainText('CP1');
  await expect(page.locator('#classSummaryBody')).toContainText('CE3');
  await expect(page.locator('#classSummaryBody')).not.toContainText('CP2');

  // Rechargement : l'assistant ne réapparaît pas et les données persistent.
  await page.reload();
  await expect(page.locator('#tbody')).toContainText('Aminata Traoré');
  await expect(page.locator('#setupWizard')).toBeHidden();
  await expect(page.locator('#bootError')).toBeHidden();
  await page.locator('#tab-btn-students').click();
  const studentDetails = page.locator('#studentsList details', { hasText: 'Aminata Traoré' });
  await studentDetails.locator('summary').click();
  await expect(studentDetails.locator('input[name="birthplace"]')).toHaveValue('Bamako');
  await expect(studentDetails.locator('summary')).toContainText('Bamako');
});

test('changement de classe : confirmation, conservation des notes et création de la matière cible', async ({ page }) => {
  await openFreshApp(page);
  await skipWizard(page);

  await addStudent(page, 'Alice', 'CP1', 'Bamako');

  // Matière et note en CP1.
  await page.locator('#tab-btn-subjects').click();
  await page.locator('#subjectClass').selectOption({ label: 'CP1' });
  await page.locator('#subjectName').fill('Mathématiques');
  await page.locator('#subjectScale').selectOption('20');
  await page.locator('#subjectCoefficient').fill('2');
  await page.locator('#subjectForm button[type="submit"]').click();
  await expect(page.locator('#toast')).toContainText('Matière ajoutée en CP1.');
  await expect(page.locator('#subjectsList')).toContainText('Mathématiques');

  await page.locator('#tab-btn-grades').click();
  await page.locator('#gradeStudent').selectOption({ label: 'Alice — CP1' });
  await page.locator('#gradeSubject').selectOption({ label: 'Mathématiques (/20)' });
  await page.locator('#gradeValue').fill('15');
  await page.locator('#gradeForm button[type="submit"]').click();
  await expect(page.locator('#toast')).toContainText('Note enregistrée.');
  await expect(page.locator('#gradesList')).toContainText('Alice');
  await expect(page.locator('#gradesList')).toContainText('Mathématiques');

  // Refus de la confirmation : aucun changement.
  await page.locator('#tab-btn-students').click();
  let details = page.locator('#studentsList details', { hasText: 'Alice' });
  await details.locator('summary').click();
  await details.locator('select[name="class_id"]').selectOption({ label: 'CP2' });
  let dialogPromise = page.waitForEvent('dialog');
  let pendingClick = details.locator('.edit-form button[type="submit"]').click();
  let dialog = await dialogPromise;
  expect(dialog.message()).toContain('Changer Alice de classe adapte ses notes');
  expect(dialog.message()).toContain('Mathématiques (créée en CP2 /20)');
  await dialog.dismiss();
  await pendingClick;

  await page.locator('#tab-btn-results').click();
  let row = page.locator('#tbody tr', { hasText: 'Alice' });
  await expect(row).toContainText('CP1');
  await expect(row).not.toContainText('CP2');

  // Acceptation : l'élève passe en CP2 avec sa note et sa matière.
  await page.locator('#tab-btn-students').click();
  details = page.locator('#studentsList details', { hasText: 'Alice' });
  await details.locator('summary').click();
  await details.locator('select[name="class_id"]').selectOption({ label: 'CP2' });
  dialogPromise = page.waitForEvent('dialog');
  pendingClick = details.locator('.edit-form button[type="submit"]').click();
  dialog = await dialogPromise;
  expect(dialog.message()).toContain('Changer Alice de classe adapte ses notes');
  await dialog.accept();
  await pendingClick;

  await expect(page.locator('#toast')).toContainText('Fiche de l’élève mise à jour.');
  await expect(page.locator('#studentsList details', { hasText: 'Alice' }).locator('summary')).toContainText('Bamako');
  await page.locator('#tab-btn-results').click();
  row = page.locator('#tbody tr', { hasText: 'Alice' });
  await expect(row).toContainText('CP2');
  await expect(row).toContainText('7.50');

  await page.locator('#tab-btn-grades').click();
  await expect(page.locator('#gradesList')).toContainText('Alice');
  await expect(page.locator('#gradesList')).toContainText('Mathématiques');
  await expect(page.locator('#gradesList')).toContainText('CP2');

  await page.locator('#tab-btn-subjects').click();
  await page.locator('#subjectClassSelect').selectOption({ label: 'CP2' });
  await expect(page.locator('#subjectsList')).toContainText('Mathématiques');
});

test('reprise du stockage : erreur au démarrage, nouvel essai et persistance après rechargement', async ({ page }) => {
  await page.addInitScript(() => {
    // Simule un premier échec d'ouverture d'IndexedDB, une seule fois par session.
    if (sessionStorage.getItem('e2e-storage-failure-done')) return;
    sessionStorage.setItem('e2e-storage-failure-done', '1');
    const proto = IDBFactory.prototype;
    const realOpen = proto.open;
    let failOnce = true;
    proto.open = function (...args) {
      if (!failOnce) return realOpen.apply(this, args);
      failOnce = false;
      const request = { error: new Error('Stockage simulé indisponible') };
      setTimeout(() => request.onerror?.(new Event('error')), 0);
      return request;
    };
    window.__restoreIndexedDB = () => {
      proto.open = realOpen;
    };
  });

  await page.goto('/');
  await expect(page.locator('#bootError')).toBeVisible();
  await expect(page.locator('#bootErrorMessage')).toContainText('Stockage simulé indisponible');
  await expect(page.locator('.app-shell')).toBeHidden();

  await page.evaluate(() => window.__restoreIndexedDB());
  await page.locator('#bootRetryBtn').click();
  await expect(page.locator('#bootError')).toBeHidden();
  await expect(page.locator('.app-shell')).toBeVisible();
  await expect(page.locator('#setupWizard')).toBeVisible();

  await skipWizard(page);
  await addStudent(page, 'Awa', 'CP1');
  await page.locator('#tab-btn-results').click();
  await expect(page.locator('#tbody')).toContainText('Awa');

  await page.reload();
  await expect(page.locator('#tbody')).toContainText('Awa');
  await expect(page.locator('#setupWizard')).toBeHidden();
  await expect(page.locator('#bootError')).toBeHidden();
});

test('synchronisation multi-onglets : les ajouts se reflètent sans rechargement', async ({ context }) => {
  const pageA = await context.newPage();
  await openFreshApp(pageA);
  await skipWizard(pageA);

  const pageB = await context.newPage();
  await pageB.goto('/');
  await expect(pageB.locator('#tbody')).toContainText('Ajoutez un élève');
  await expect(pageB.locator('#setupWizard')).toBeHidden();
  await expect(pageB.locator('#bootError')).toBeHidden();

  await addStudent(pageA, 'Alice', 'CP1');
  await pageA.locator('#tab-btn-results').click();
  await expect(pageA.locator('#tbody')).toContainText('Alice');

  // L'ajout fait dans l'onglet B apparaît automatiquement dans l'onglet A.
  await addStudent(pageB, 'Bob', 'CP2');
  await expect(pageA.locator('#tbody')).toContainText('Bob');
  await expect(pageA.locator('#tbody')).toContainText('Alice');

  await pageB.locator('#tab-btn-results').click();
  await expect(pageB.locator('#tbody')).toContainText('Alice');
  await expect(pageB.locator('#tbody')).toContainText('Bob');
});
