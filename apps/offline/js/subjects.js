/* Matières rattachées à une classe.
 *
 * Chaque matière appartient à une seule classe. Elle porte elle-même son nom,
 * son barème, son coefficient, son arrondi et son rôle dans la moyenne.
 * Pour utiliser le même intitulé dans plusieurs classes, on crée une matière
 * distincte dans chaque classe : chacune peut ainsi avoir son propre barème.
 */

export const ROUNDING_OPTIONS = [0, 0.25, 0.5, 1];

export function normalizeScale(value) {
  return Number(value) === 10 ? 10 : 20;
}

export function normalizeCoefficient(value, scale) {
  if (value === '' || value == null) return normalizeScale(scale) / 10;
  const number = Number(value);
  if (Number.isFinite(number) && number >= 0 && number <= 100) return number;
  return normalizeScale(scale) / 10;
}

export function normalizeRounding(value) {
  const number = Number(value);
  return ROUNDING_OPTIONS.includes(number) ? number : 0;
}

/** Clé de rapprochement : « Français » et « francais » désignent la même matière. */
export function normalizeSubjectKey(name) {
  return String(name || '')
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

export function normalizeSubject(subject = {}) {
  const scale = normalizeScale(subject.scale);
  return {
    class_id: Number(subject.class_id),
    name: String(subject.name || '').trim(),
    scale,
    coefficient: normalizeCoefficient(subject.coefficient, scale),
    counts: subject.counts !== false,
    rounding: normalizeRounding(subject.rounding),
  };
}

/** Matières d'une classe, triées par nom. */
export function subjectsForClass(data, classId) {
  return (data.subjects || [])
    .filter((subject) => Number(subject.class_id) === Number(classId))
    .sort((a, b) => a.name.localeCompare(b.name, 'fr'));
}

/** Retrouve la matière d'une classe portant le même intitulé. */
export function subjectForClassByName(data, classId, name) {
  const key = normalizeSubjectKey(name);
  if (!key) return null;
  return subjectsForClass(data, classId)
    .find((subject) => normalizeSubjectKey(subject.name) === key) || null;
}

export function subjectById(data, id) {
  return (data.subjects || []).find((subject) => Number(subject.id) === Number(id)) || null;
}

/**
 * Colonnes à afficher pour la portée courante.
 * - Une classe : ses matières, avec leurs barèmes et coefficients.
 * - Toute l'école : les intitulés présents dans les classes exportées, regroupés
 *   par nom. Chaque élève est ensuite rattaché à la matière de sa propre classe.
 */
export function scopeSubjects(data, classFilter = 'all') {
  if (classFilter !== 'all' && classFilter != null) {
    return subjectsForClass(data, classFilter)
      .map((subject) => ({ ...subject, key: normalizeSubjectKey(subject.name) }));
  }

  const usedClasses = new Set(
    (data.students || [])
      .filter((student) => !data.activeYear || (student.school_year || data.activeYear) === data.activeYear)
      .map((student) => Number(student.class_id)),
  );
  const grouped = new Map();
  for (const subject of data.subjects || []) {
    if (usedClasses.size && !usedClasses.has(Number(subject.class_id))) continue;
    const key = normalizeSubjectKey(subject.name);
    if (!key) continue;
    if (!grouped.has(key)) {
      grouped.set(key, {
        id: null,
        class_id: null,
        key,
        name: subject.name,
        scale: null,
        coefficient: null,
        counts: true,
        rounding: 0,
      });
    }
  }
  return [...grouped.values()].sort((a, b) => a.name.localeCompare(b.name, 'fr'));
}

/** Matière d'un élève correspondant à une colonne d'affichage. */
export function subjectForColumn(data, student, column) {
  if (!column) return null;
  if (column.id && Number(column.class_id) === Number(student.class_id)) {
    return subjectById(data, column.id);
  }
  return subjectForClassByName(data, student.class_id, column.key || column.name);
}

/** Moyenne d'une matière, arrondie selon le réglage de la matière. */
export function roundSubjectAverage(value, subject) {
  const scale = normalizeScale(subject?.scale);
  const clamped = Math.min(scale, Math.max(0, Number(value)));
  const step = normalizeRounding(subject?.rounding);
  const rounded = step > 0 ? Math.round(clamped / step) * step : clamped;
  return Math.round(Math.min(scale, rounded) * 100) / 100;
}

/**
 * Moyenne générale sur 10 : chaque moyenne de matière est ramenée sur 10,
 * multipliée par son coefficient, puis divisée par la somme des coefficients.
 */
export function weightedGeneralAverage(entries) {
  let total = 0;
  let weights = 0;
  for (const entry of entries) {
    if (entry.average == null || entry.counts === false) continue;
    const coefficient = Number(entry.coefficient);
    if (!(coefficient > 0)) continue;
    const normalized = (entry.average / normalizeScale(entry.scale)) * 10;
    total += normalized * coefficient;
    weights += coefficient;
  }
  if (!weights) return null;
  return Math.min(10, Math.round((total / weights) * 100) / 100);
}
