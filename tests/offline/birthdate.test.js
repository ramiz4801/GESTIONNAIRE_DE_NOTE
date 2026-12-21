import test from 'node:test';
import assert from 'node:assert/strict';
import {
  asciiDigits,
  birthdateCursorPosition,
  BIRTHDATE_FORMAT_ERROR,
  formatBirthdate,
  formatBirthdateInput,
  parseBirthdate,
} from '../../apps/offline/js/domain/birthdate.js';

const NOW = new Date(2026, 11, 21);

test('formatBirthdate convertit ISO vers JJ/MM/AAAA', () => {
  assert.equal(formatBirthdate('2015-02-01'), '01/02/2015');
  assert.equal(formatBirthdate(''), '');
  assert.equal(formatBirthdate('invalide'), 'invalide');
});

test('formatBirthdateInput insère les slashs et accepte le collage ISO', () => {
  assert.equal(formatBirthdateInput('1/2/2015'), '12/20/15');
  assert.equal(formatBirthdateInput('01022015'), '01/02/2015');
  assert.equal(formatBirthdateInput('01-02-2015'), '01/02/2015');
  assert.equal(formatBirthdateInput('2015-02-01'), '01/02/2015');
  assert.equal(formatBirthdateInput('12'), '12');
  assert.equal(formatBirthdateInput('123'), '12/3');
  assert.equal(formatBirthdateInput('1234'), '12/34');
  assert.equal(formatBirthdateInput('12345'), '12/34/5');
  assert.equal(formatBirthdateInput('٠١٠٢٢٠١٥'), '01/02/2015');
  assert.equal(asciiDigits('٢٠١٥'), '2015');
});

test('parseBirthdate accepte les formats courants et stocke en ISO', () => {
  assert.deepEqual(parseBirthdate('01/02/2015', NOW), { ok: true, iso: '2015-02-01' });
  assert.deepEqual(parseBirthdate('1/2/2015', NOW), { ok: true, iso: '2015-02-01' });
  assert.deepEqual(parseBirthdate('01022015', NOW), { ok: true, iso: '2015-02-01' });
  assert.deepEqual(parseBirthdate('01-02-2015', NOW), { ok: true, iso: '2015-02-01' });
  assert.deepEqual(parseBirthdate('2015-02-01', NOW), { ok: true, iso: '2015-02-01' });
  assert.deepEqual(parseBirthdate('٢٩/٠٢/٢٠١٦', NOW), { ok: true, iso: '2016-02-29' });
  assert.deepEqual(parseBirthdate('', NOW), { ok: true, iso: '' });
});

test('parseBirthdate rejette les dates inexistantes, futures ou trop anciennes', () => {
  assert.equal(parseBirthdate('29/02/2015', NOW).ok, false);
  assert.equal(parseBirthdate('31/04/2015', NOW).ok, false);
  assert.equal(parseBirthdate('01/02/1899', NOW).ok, false);
  assert.equal(parseBirthdate('01/02/3000', NOW).message, 'La date de naissance ne peut pas être dans le futur.');
  assert.equal(parseBirthdate('32/01/2015', NOW).message, BIRTHDATE_FORMAT_ERROR);
  assert.equal(parseBirthdate('abc', NOW).message, BIRTHDATE_FORMAT_ERROR);
});

test('birthdateCursorPosition conserve la position après les chiffres saisis', () => {
  assert.deepEqual(birthdateCursorPosition('0102', 4), { formatted: '01/02', position: 5 });
  assert.deepEqual(birthdateCursorPosition('01022015', 8), { formatted: '01/02/2015', position: 10 });
  assert.deepEqual(birthdateCursorPosition('2015-02-01', 10), { formatted: '01/02/2015', position: 10 });
});
