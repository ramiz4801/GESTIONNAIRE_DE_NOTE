/* Saisie et validation de la date de naissance (format d'affichage JJ/MM/AAAA,
 * stockage ISO AAAA-MM-JJ). Module pur, sans accès au DOM. */

export const BIRTHDATE_FORMAT_ERROR =
  'Date de naissance invalide. Utilisez le format JJ/MM/AAAA (ex. 12/03/2018).';

const DIGIT_MAP = {
  '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
  '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4', '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9',
};

export function asciiDigits(value) {
  return String(value || '').replace(/[٠-٩۰-۹]/g, (digit) => DIGIT_MAP[digit] || digit);
}

/** Convertit une date ISO en JJ/MM/AAAA pour l'affichage. */
export function formatBirthdate(value) {
  if (!value) return '';
  const parts = String(value).split('-');
  if (parts.length !== 3) return String(value);
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

/** Formate la saisie au clavier en insérant automatiquement les « / ». */
export function formatBirthdateInput(value) {
  const raw = asciiDigits(value).trim();
  const iso = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (iso) return `${iso[3]}/${iso[2]}/${iso[1]}`;
  const digits = raw.replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
}

/**
 * Valide une date réelle, non future et postérieure à 1900.
 * Accepte JJ/MM/AAAA, J/M/AAAA, JJ-MM-AAAA, JJMMAAAA, AAAA-MM-JJ (collage ISO)
 * et les chiffres arabes orientaux.
 */
export function parseBirthdate(value, now = new Date()) {
  const raw = asciiDigits(value).trim();
  if (!raw) return { ok: true, iso: '' };
  let day;
  let month;
  let year;
  let match = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (match) {
    year = Number(match[1]);
    month = Number(match[2]);
    day = Number(match[3]);
  } else {
    match = raw.match(/^(\d{1,2})[\/.\-\s](\d{1,2})[\/.\-\s](\d{4})$/);
    if (match) {
      day = Number(match[1]);
      month = Number(match[2]);
      year = Number(match[3]);
    } else {
      match = raw.match(/^(\d{2})(\d{2})(\d{4})$/);
      if (!match) return { ok: false, message: BIRTHDATE_FORMAT_ERROR };
      day = Number(match[1]);
      month = Number(match[2]);
      year = Number(match[3]);
    }
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    year < 1900
    || date.getUTCFullYear() !== year
    || date.getUTCMonth() !== month - 1
    || date.getUTCDate() !== day
  ) {
    return { ok: false, message: BIRTHDATE_FORMAT_ERROR };
  }
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  if (date.getTime() > today) {
    return { ok: false, message: 'La date de naissance ne peut pas être dans le futur.' };
  }
  return {
    ok: true,
    iso: `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
  };
}

/**
 * Position du curseur après formatage automatique, en conservant le nombre
 * de chiffres saisis avant le curseur.
 */
export function birthdateCursorPosition(rawValue, cursor) {
  const formatted = formatBirthdateInput(rawValue);
  const digitsBefore = String(rawValue || '').slice(0, cursor ?? String(rawValue || '').length)
    .replace(/\D/g, '').length;
  let position = 0;
  let seen = 0;
  while (position < formatted.length && seen < digitsBefore) {
    if (/\d/.test(formatted[position])) seen += 1;
    position += 1;
  }
  return { formatted, position };
}
