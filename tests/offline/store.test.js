import test from 'node:test';
import assert from 'node:assert/strict';
import { resetFakeIndexedDB } from './helpers/fake-indexeddb.js';
import { addStudent } from '../../apps/offline/js/db.js';
import { createStore } from '../../apps/offline/js/store.js';

async function waitFor(predicate, timeout = 1000) {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeout) throw new Error('Condition non atteinte dans le délai.');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

test('store: initialisation, refresh et synchronisation inter-onglets', async () => {
  resetFakeIndexedDB();
  const storeA = createStore();
  await storeA.init();
  assert.equal(storeA.state.classes.length, 7);
  assert.ok(storeA.state.activeYear);
  assert.equal(storeA.state.students.length, 0);

  const storeB = createStore();
  await storeB.init();
  assert.equal(storeB.state.students.length, 0);
  let notifications = 0;
  const unsubscribe = storeB.subscribe(() => { notifications += 1; });

  await addStudent(storeA.db, {
    name: 'Alice',
    class_id: 1,
    school_year: storeA.state.activeYear,
    sex: 'F',
    birthdate: '2018-03-12',
  });
  await storeA.refresh();
  assert.equal(storeA.state.students.length, 1);

  // L'autre onglet (storeB) est prévenu et recharge son état sans rediffuser.
  await waitFor(() => storeB.state.students.length === 1);
  assert.equal(storeB.state.students[0].name, 'Alice');
  assert.ok(notifications >= 1);

  // Le filtre de classe retombe sur « all » si la classe n'existe plus.
  storeB.patch({ classFilter: '999' });
  await storeB.refresh();
  assert.equal(storeB.state.classFilter, 'all');

  unsubscribe();
  storeA.destroy();
  storeB.destroy();
});
