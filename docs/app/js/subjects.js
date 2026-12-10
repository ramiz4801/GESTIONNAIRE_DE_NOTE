/* Réglages des matières, par classe.
 *
 * Le catalogue des matières reste commun à l'école. Pour chaque classe, une
 * configuration peut surcharger le nom affiché, le barème, le coefficient,
 * l'arrondi et la prise en compte dans la moyenne. En l'absence de
 * configuration enregistrée, les valeurs par défaut reprennent celles de la
 * matière (barème /10 ou /20, coefficient = barème / 10).
 */

export const ROUNDING_OPTIONS = [0, 0.25, 0.5, 1];

export function normalizeScale(value) {
  return Number(value) === 10 ? 10 : 20;
}

export function normalizeCoefficient(value, scale) {
  const number = Number(value);
  if (Number.isFinite(number) && number >= 0 && number <= 100) return number;
  return normalizeScale(scale) / 10;
}

export function normalizeRounding(value) {
  const number = Number(value);
  return ROUNDING_OPTIONS.includes(number) ? number : 0;
}

export function defaultClassSubject(subject) {
  const scale = normalizeScale(subject?.scale);
  return {
    name: subject?.name || '',
    scale,
    coefficient: scale / 10,
    active: true,
    counts: true,
    rounding: 0,
  };
}

export function classSubjectConfig(data, classId, subjectId) {
  const subject = (data.subjects || []).find((item) => Number(item.id) === Number(subjectId));
  if (!subject) return null;
  const base = defaultClassSubject(subject);
  const saved = (data.classSubjects || []).find((row) => (
    Number(row.class_id) === Number(classId) && Number(row.subject_id) === Number(subjectId)
  ));
  if (!saved) return base;
  const scale = normalizeScale(saved.scale ?? base.scale);
  return {
    name: String(saved.name || '').trim() || base.name,
    scale,
    coefficient: normalizeCoefficient(saved.coefficient, scale),
    active: saved.active !== false,
    counts: saved.active !== false && saved.counts !== false,
    rounding: normalizeRounding(saved.rounding),
  };
}

/** Toutes les matières du catalogue avec leur configuration pour une classe. */
export function classSubjectEntries(data, classId) {
  return (data.subjects || []).map((subject) => {
    const config = classSubjectConfig(data, classId, subject.id) || defaultClassSubject(subject);
    return { ...subject, name: config.name, displayName: config.name, config };
  });
}

/** Matières réellement suivies dans une classe. */
export function subjectsForClass(data, classId) {
  return classSubjectEntries(data, classId).filter((entry) => entry.config.active);
}

/**
 * Colonnes à afficher pour la portée courante.
 * - Une classe : ses matières actives, avec ses noms et ses barèmes.
 * - Toute l'école : le catalogue commun, pour garder des colonnes stables.
 */
export function scopeSubjects(data, classFilter = 'all') {
  if (classFilter !== 'all' && classFilter != null) return subjectsForClass(data, classFilter);
  const used = new Set();
  for (const student of data.students || []) {
    for (const entry of subjectsForClass(data, student.class_id)) used.add(Number(entry.id));
  }
  return (data.subjects || [])
    .filter((subject) => !(data.students || []).length || used.has(Number(subject.id)))
    .map((subject) => ({ ...subject, displayName: subject.name, config: null }));
}

/** Moyenne d'une matière, arrondie selon le réglage de la classe. */
export function roundSubjectAverage(value, config) {
  const scale = normalizeScale(config?.scale);
  const clamped = Math.min(scale, Math.max(0, Number(value)));
  const step = normalizeRounding(config?.rounding);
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
    if (entry.average == null || !entry.counts) continue;
    const coefficient = Number(entry.coefficient);
    if (!(coefficient > 0)) continue;
    const normalized = (entry.average / normalizeScale(entry.scale)) * 10;
    total += normalized * coefficient;
    weights += coefficient;
  }
  if (!weights) return null;
  return Math.min(10, Math.round((total / weights) * 100) / 100);
}
