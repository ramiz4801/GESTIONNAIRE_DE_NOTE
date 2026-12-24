/* Bulletins scolaires imprimables (PDF généré localement, sans dépendance).
 *
 * - `buildBulletins` prépare les données d'un bulletin par élève : moyennes
 *   par matière, moyenne générale, rang dans la classe, moyenne de la classe,
 *   appréciation et observations.
 * - `buildBulletinsPdf` assemble un PDF A4 (une page par élève, avec report
 *   automatique si la liste des matières est très longue).
 */

import { subjectsForClass, normalizeScale } from './subjects.js';
import {
  classNameById,
  classNameOf,
  scopedStudentsOf,
  sexLabel,
  yearStudentsOf,
} from './domain/school.js';
import { compute } from './domain/grades.js';
import { formatBirthdate } from './domain/birthdate.js';

export function appreciationForAverage(average) {
  if (average == null || !Number.isFinite(Number(average))) {
    return {
      label: 'Non évalué',
      comment: 'Aucune note n’est encore enregistrée pour cet élève.',
    };
  }
  const value = Number(average);
  if (value >= 9) return { label: 'Excellent', comment: 'Résultats remarquables, poursuivez ainsi.' };
  if (value >= 8) return { label: 'Très bien', comment: 'Très bon travail, continuez vos efforts.' };
  if (value >= 7) return { label: 'Bien', comment: 'Ensemble satisfaisant, des progrès restent possibles.' };
  if (value >= 6) return { label: 'Assez bien', comment: 'Des acquis solides, continuez à progresser.' };
  if (value >= 5) return { label: 'Passable', comment: 'Les bases sont fragiles, plus de régularité est nécessaire.' };
  return { label: 'Insuffisant', comment: 'Des difficultés persistent, un accompagnement est recommandé.' };
}

function round2(value) {
  return Math.round(Number(value) * 100) / 100;
}

/** Données de bulletins pour la sélection courante (ou un élève précis). */
export function buildBulletins(state, options = {}) {
  const selectedId = options.studentId != null && options.studentId !== ''
    ? Number(options.studentId)
    : null;
  const yearStudents = yearStudentsOf(state);
  const scoped = scopedStudentsOf(state).filter(
    (student) => selectedId == null || Number(student.id) === selectedId,
  );
  if (!scoped.length) return [];

  const classStudents = new Map();
  for (const student of yearStudents) {
    const classId = Number(student.class_id);
    if (!classStudents.has(classId)) classStudents.set(classId, []);
    classStudents.get(classId).push(student);
  }
  const classStats = new Map();
  for (const [classId, students] of classStudents) {
    classStats.set(classId, compute(state, students));
  }
  const classOrder = new Map(
    (state.classes || []).map((klass, index) => [
      Number(klass.id),
      Number.isFinite(Number(klass.order)) ? Number(klass.order) : index,
    ]),
  );
  const ordered = [...scoped].sort((a, b) => {
    const classA = classOrder.get(Number(a.class_id)) ?? 999;
    const classB = classOrder.get(Number(b.class_id)) ?? 999;
    if (classA !== classB) return classA - classB;
    return a.name.localeCompare(b.name, 'fr');
  });

  return ordered.map((student) => {
    const classId = Number(student.class_id);
    const stats = classStats.get(classId) || compute(state, [student]);
    const studentStats = stats.studentStats[student.id] || { average: null, perSubject: {} };
    const subjects = subjectsForClass(state, classId).map((subject) => {
      const scale = normalizeScale(subject.scale);
      const average = studentStats.perSubject[subject.id];
      const hasAverage = average != null;
      return {
        id: subject.id,
        name: subject.name,
        scale,
        coefficient: Number(subject.coefficient),
        counts: subject.counts !== false,
        average: hasAverage ? Number(average) : null,
        averageOn10: hasAverage ? round2((Number(average) / scale) * 10) : null,
      };
    });
    const average = studentStats.average ?? null;
    return {
      student,
      studentName: student.name,
      classId,
      className: classNameOf(student, state),
      classSize: (classStudents.get(classId) || []).length,
      schoolYear: state.activeYear || '',
      birthdate: formatBirthdate(student.birthdate),
      sex: sexLabel(student.sex),
      subjects,
      average,
      rank: stats.ranks[student.id] ?? null,
      classAverage: stats.classAvg ?? null,
      appreciation: appreciationForAverage(average),
      observation: student.notes || '',
    };
  });
}

/* ------------------------------ PDF : outils ------------------------------ */

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN = 42;
const CONTENT_W = PAGE_W - MARGIN * 2;

const COLORS = {
  primary: [0.0588, 0.4627, 0.4314],
  primaryDark: [0.0667, 0.3686, 0.3490],
  ink: [0.0627, 0.1647, 0.1647],
  muted: [0.3725, 0.4510, 0.4431],
  border: [0.8588, 0.9059, 0.8980],
  soft: [0.945, 0.976, 0.969],
  white: [1, 1, 1],
  pale: [0.8, 0.9608, 0.9451],
};

const WINANSI_EXTRA = new Map([
  [0x20AC, 0x80], [0x201A, 0x82], [0x0192, 0x83], [0x201E, 0x84],
  [0x2026, 0x85], [0x2020, 0x86], [0x2021, 0x87], [0x02C6, 0x88],
  [0x2030, 0x89], [0x0160, 0x8A], [0x2039, 0x8B], [0x0152, 0x8C],
  [0x017D, 0x8E], [0x2018, 0x91], [0x2019, 0x92], [0x201C, 0x93],
  [0x201D, 0x94], [0x2022, 0x95], [0x2013, 0x96], [0x2014, 0x97],
  [0x02DC, 0x98], [0x2122, 0x99], [0x0161, 0x9A], [0x203A, 0x9B],
  [0x0153, 0x9C], [0x017E, 0x9E], [0x0178, 0x9F],
]);

function encodeWinAnsiChar(char) {
  const code = char.codePointAt(0);
  if (code === 0x09 || code === 0x0A || code === 0x0D) return 0x20;
  if (code >= 0x20 && code <= 0x7E) return code;
  if (code >= 0xA0 && code <= 0xFF) return code;
  if (WINANSI_EXTRA.has(code)) return WINANSI_EXTRA.get(code);
  if (code === 0x202F || code === 0x2009 || code === 0x2007) return 0x20;
  return 0x3F;
}

function pdfEscapeText(text) {
  let out = '';
  for (const char of String(text ?? '')) {
    const byte = encodeWinAnsiChar(char);
    if (byte === 0x28 || byte === 0x29 || byte === 0x5C) {
      out += `\\${String.fromCharCode(byte)}`;
    } else if (byte < 0x20 || byte > 0x7E) {
      out += `\\${byte.toString(8).padStart(3, '0')}`;
    } else {
      out += String.fromCharCode(byte);
    }
  }
  return out;
}

function pdfNumber(value) {
  const rounded = Math.round(Number(value) * 1000) / 1000;
  return (Object.is(rounded, -0) ? 0 : rounded).toString();
}

function charWidth(char) {
  if (char === ' ') return 0.278;
  if ('ilI.,:;!|\'`'.includes(char)) return 0.28;
  if ('fjrt()-[]'.includes(char)) return 0.34;
  if ('mwMW@'.includes(char)) return 0.86;
  if (char >= 'A' && char <= 'Z') return 0.69;
  if (char >= '0' && char <= '9') return 0.556;
  if ('éèêëàâäçîïôöùûüÉÈÊËÀÂÄÇÎÏÔÖÙÛÜœæ'.includes(char)) return 0.55;
  return 0.53;
}

function textWidth(text, size, bold = false) {
  let width = 0;
  for (const char of String(text ?? '')) width += charWidth(char);
  return width * size * (bold ? 1.04 : 1);
}

function fitText(text, maxWidth, size, bold = false) {
  let value = String(text ?? '');
  if (textWidth(value, size, bold) <= maxWidth) return value;
  while (value.length > 1 && textWidth(`${value}…`, size, bold) > maxWidth) {
    value = value.slice(0, -1);
  }
  return `${value.trimEnd()}…`;
}

function wrapText(text, maxWidth, size, bold = false) {
  const words = String(text ?? '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  if (!words.length) return [];
  const lines = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (textWidth(candidate, size, bold) <= maxWidth) {
      current = candidate;
      continue;
    }
    if (current) lines.push(current);
    if (textWidth(word, size, bold) <= maxWidth) {
      current = word;
    } else {
      let chunk = '';
      for (const char of word) {
        if (chunk && textWidth(chunk + char, size, bold) > maxWidth) {
          lines.push(chunk);
          chunk = char;
        } else {
          chunk += char;
        }
      }
      current = chunk;
    }
  }
  if (current) lines.push(current);
  return lines;
}

export function formatFr(value, digits = 2) {
  if (value == null || !Number.isFinite(Number(value))) return '—';
  return Number(value).toFixed(digits).replace('.', ',');
}

function formatShort(value) {
  if (value == null || !Number.isFinite(Number(value))) return '—';
  return String(Math.round(Number(value) * 100) / 100).replace('.', ',');
}

function formatDateFr(date) {
  return `${String(date.getDate()).padStart(2, '0')}/${String(date.getMonth() + 1).padStart(2, '0')}/${date.getFullYear()}`;
}

function createCanvas() {
  const pages = [];
  let ops = [];

  function newPage() {
    ops = [];
    pages.push(ops);
    return ops;
  }

  function setFill(rgb) {
    ops.push(`${pdfNumber(rgb[0])} ${pdfNumber(rgb[1])} ${pdfNumber(rgb[2])} rg`);
  }

  function setStroke(rgb) {
    ops.push(`${pdfNumber(rgb[0])} ${pdfNumber(rgb[1])} ${pdfNumber(rgb[2])} RG`);
  }

  newPage();

  return {
    pages,
    newPage,
    get count() {
      return pages.length;
    },
    rect(x, yTop, width, height, { fill = null, stroke = null, lineWidth = 0.8 } = {}) {
      if (fill) setFill(fill);
      if (stroke) {
        setStroke(stroke);
        ops.push(`${pdfNumber(lineWidth)} w`);
      }
      const y = PAGE_H - yTop - height;
      ops.push(`${pdfNumber(x)} ${pdfNumber(y)} ${pdfNumber(width)} ${pdfNumber(height)} re`);
      if (fill && stroke) ops.push('B');
      else if (fill) ops.push('f');
      else if (stroke) ops.push('S');
    },
    line(x1, y1, x2, y2, color = COLORS.border, width = 0.8) {
      setStroke(color);
      ops.push(
        `${pdfNumber(width)} w ${pdfNumber(x1)} ${pdfNumber(PAGE_H - y1)} m `
        + `${pdfNumber(x2)} ${pdfNumber(PAGE_H - y2)} l S`,
      );
    },
    text(value, x, yBase, {
      size = 10,
      bold = false,
      color = COLORS.ink,
      align = 'left',
      maxWidth = null,
    } = {}) {
      let content = String(value ?? '');
      if (maxWidth != null) content = fitText(content, maxWidth, size, bold);
      if (!content) return 0;
      const width = textWidth(content, size, bold);
      let drawX = x;
      if (align === 'right') drawX = x - width;
      else if (align === 'center') drawX = x - width / 2;
      setFill(color);
      ops.push(
        `BT /${bold ? 'F2' : 'F1'} ${pdfNumber(size)} Tf `
        + `${pdfNumber(drawX)} ${pdfNumber(PAGE_H - yBase)} Td `
        + `(${pdfEscapeText(content)}) Tj ET`,
      );
      return width;
    },
  };
}

/* ------------------------------ PDF : mise en page ------------------------------ */

function drawPageHeader(canvas, bulletin, { continuation = false } = {}) {
  canvas.rect(0, 0, PAGE_W, 78, { fill: COLORS.primary });
  canvas.text('GESTIONNAIRE DE NOTES', MARGIN, 27, {
    size: 8.5,
    bold: true,
    color: COLORS.pale,
  });
  canvas.text(continuation ? 'Bulletin scolaire (suite)' : 'Bulletin scolaire', MARGIN, 54, {
    size: 22,
    bold: true,
    color: COLORS.white,
  });
  canvas.text('Année scolaire', PAGE_W - MARGIN, 27, {
    size: 8.5,
    color: COLORS.pale,
    align: 'right',
  });
  canvas.text(bulletin.schoolYear || '—', PAGE_W - MARGIN, 52, {
    size: 13,
    bold: true,
    color: COLORS.white,
    align: 'right',
  });
}

function drawStudentCard(canvas, bulletin) {
  const y = 94;
  const rightX = PAGE_W - MARGIN - 190;
  const nameLeft = MARGIN + 18;
  const nameWidth = rightX - nameLeft - 12;
  const studentName = String(bulletin.studentName || '');

  let nameSize = 15;
  let nameLines = wrapText(studentName, nameWidth, nameSize, true);
  if (nameLines.length > 1) {
    // Un nom long est réparti sur plusieurs lignes plutôt que tronqué :
    // les prénoms placés en fin de chaîne restent ainsi lisibles.
    for (const candidateSize of [13, 11.5, 10, 9]) {
      const candidateLines = wrapText(studentName, nameWidth, candidateSize, true);
      nameSize = candidateSize;
      nameLines = candidateLines;
      if (candidateLines.length <= 3) break;
    }
  }

  const nameFirstBaseline = nameLines.length === 1 ? y + 26 : y + 21;
  const lineHeight = nameSize + 2.5;
  const detailsBaseline = nameLines.length === 1
    ? y + 48
    : nameFirstBaseline + (nameLines.length - 1) * lineHeight + 18;
  const height = Math.max(66, detailsBaseline - y + 17);

  canvas.rect(MARGIN, y, CONTENT_W, height, { fill: COLORS.soft, stroke: COLORS.border });
  canvas.rect(MARGIN, y, 5, height, { fill: COLORS.primary });
  nameLines.forEach((line, index) => {
    canvas.text(line, nameLeft, nameFirstBaseline + index * lineHeight, {
      size: nameSize,
      bold: true,
      color: COLORS.ink,
    });
  });

  const details = [
    `Classe : ${bulletin.className}`,
    bulletin.birthdate ? `Né(e) le ${bulletin.birthdate}` : '',
    bulletin.sex || '',
  ].filter(Boolean).join(' · ');
  canvas.text(details, nameLeft, detailsBaseline, {
    size: 9.5,
    color: COLORS.muted,
    maxWidth: nameWidth,
  });

  const middle = y + height / 2;
  canvas.line(rightX, y + 12, rightX, y + height - 12, COLORS.border, 0.8);
  canvas.text('Moyenne /10', rightX + 12, middle - 11, {
    size: 7.5,
    bold: true,
    color: COLORS.muted,
  });
  canvas.text(formatFr(bulletin.average), rightX + 12, middle + 13, {
    size: 16,
    bold: true,
    color: COLORS.primaryDark,
  });
  canvas.text('Rang', rightX + 108, middle - 11, {
    size: 7.5,
    bold: true,
    color: COLORS.muted,
  });
  canvas.text(
    bulletin.rank != null ? `${bulletin.rank} / ${bulletin.classSize}` : '—',
    rightX + 108,
    middle + 13,
    { size: 16, bold: true, color: COLORS.primaryDark },
  );
  return y + height;
}

function drawTableHeader(canvas, y) {
  const rowHeight = 24;
  canvas.rect(MARGIN, y, CONTENT_W, rowHeight, { fill: COLORS.primaryDark });
  const baseline = y + 16;
  canvas.text('Matière', MARGIN + 10, baseline, {
    size: 8.5,
    bold: true,
    color: COLORS.white,
  });
  canvas.text('Moyenne', MARGIN + 240, baseline, {
    size: 8.5,
    bold: true,
    color: COLORS.white,
    align: 'right',
  });
  canvas.text('Barème', MARGIN + 270, baseline, {
    size: 8.5,
    bold: true,
    color: COLORS.white,
    align: 'center',
  });
  canvas.text('Coef.', MARGIN + 345, baseline, {
    size: 8.5,
    bold: true,
    color: COLORS.white,
    align: 'right',
  });
  canvas.text('/10', MARGIN + CONTENT_W - 10, baseline, {
    size: 8.5,
    bold: true,
    color: COLORS.white,
    align: 'right',
  });
  return y + rowHeight;
}

function drawContinuationPage(canvas, bulletin, { table = false } = {}) {
  canvas.newPage();
  drawPageHeader(canvas, bulletin, { continuation: true });
  const title = `${bulletin.studentName} · ${bulletin.className}`;
  const titleLines = wrapText(title, CONTENT_W, 10.5, true);
  titleLines.forEach((line, index) => {
    canvas.text(line, MARGIN, 108 + index * 13, {
      size: 10.5,
      bold: true,
      color: COLORS.ink,
    });
  });
  const nextY = 122 + (titleLines.length - 1) * 13;
  if (!table) return nextY + 10;
  return drawTableHeader(canvas, nextY);
}

function drawSignatureBlock(canvas, y) {
  if (y + 66 > PAGE_H - 56) return false;
  const baseline = y + 32;
  canvas.text('Le/La titulaire', MARGIN, baseline, { size: 9, color: COLORS.muted });
  canvas.line(MARGIN, baseline + 6, MARGIN + 180, baseline + 6, COLORS.border, 0.8);
  canvas.text('Le/La directeur(trice)', PAGE_W - MARGIN - 180, baseline, {
    size: 9,
    color: COLORS.muted,
  });
  canvas.line(PAGE_W - MARGIN - 180, baseline + 6, PAGE_W - MARGIN, baseline + 6, COLORS.border, 0.8);
  return true;
}

function drawBulletin(canvas, bulletin) {
  drawPageHeader(canvas, bulletin);
  const cardBottom = drawStudentCard(canvas, bulletin);
  let y = drawTableHeader(canvas, cardBottom + 18);

  const subjectColumnRight = MARGIN + 240;
  const scaleCenter = MARGIN + 270;
  const coefficientRight = MARGIN + 345;
  const on10Right = MARGIN + CONTENT_W - 10;
  const subjectLeft = MARGIN + 10;
  const rowHeight = 21;

  if (!bulletin.subjects.length) {
    canvas.rect(MARGIN, y, CONTENT_W, 32, { fill: COLORS.soft, stroke: COLORS.border });
    canvas.text('Aucune matière rattachée à cette classe.', MARGIN + 10, y + 21, {
      size: 9.5,
      color: COLORS.muted,
    });
    y += 32;
  }

  bulletin.subjects.forEach((subject, index) => {
    if (y + rowHeight > PAGE_H - 200) {
      y = drawContinuationPage(canvas, bulletin, { table: true });
    }
    if (index % 2 === 1) {
      canvas.rect(MARGIN, y, CONTENT_W, rowHeight, { fill: [0.975, 0.99, 0.985] });
    }
    canvas.line(MARGIN, y + rowHeight, MARGIN + CONTENT_W, y + rowHeight, COLORS.border, 0.5);
    const baseline = y + 14.5;
    canvas.text(
      `${subject.name}${subject.counts ? '' : ' *'}`,
      subjectLeft,
      baseline,
      {
        size: 9.5,
        color: subject.counts ? COLORS.ink : COLORS.muted,
        maxWidth: 222,
      },
    );
    canvas.text(
      subject.average != null ? formatFr(subject.average) : '—',
      subjectColumnRight,
      baseline,
      { size: 9.5, color: COLORS.ink, align: 'right' },
    );
    canvas.text(`/${subject.scale}`, scaleCenter, baseline, {
      size: 9,
      color: COLORS.muted,
      align: 'center',
    });
    canvas.text(
      subject.counts ? formatShort(subject.coefficient) : 'hors moy.',
      coefficientRight,
      baseline,
      { size: subject.counts ? 9.5 : 7.5, color: COLORS.muted, align: 'right' },
    );
    canvas.text(
      subject.averageOn10 != null ? formatFr(subject.averageOn10) : '—',
      on10Right,
      baseline,
      {
        size: 9.5,
        bold: subject.counts,
        color: subject.counts ? COLORS.primaryDark : COLORS.muted,
        align: 'right',
      },
    );
    y += rowHeight;
  });

  if (bulletin.subjects.some((subject) => !subject.counts)) {
    y += 14;
    canvas.text('* Matière non prise en compte dans la moyenne générale.', MARGIN, y, {
      size: 7.5,
      color: COLORS.muted,
      maxWidth: CONTENT_W,
    });
  }

  y += 18;
  if (y + 220 > PAGE_H - 56) {
    y = drawContinuationPage(canvas, bulletin);
  }

  // Synthèse : moyenne générale, rang, moyenne de la classe.
  const summaryHeight = 62;
  canvas.rect(MARGIN, y, CONTENT_W, summaryHeight, {
    fill: COLORS.soft,
    stroke: COLORS.border,
  });
  const columns = [
    { label: 'Moyenne générale', value: bulletin.average != null ? `${formatFr(bulletin.average)} / 10` : '—' },
    { label: 'Rang dans la classe', value: bulletin.rank != null ? `${bulletin.rank} / ${bulletin.classSize}` : '—' },
    { label: 'Moyenne de la classe', value: bulletin.classAverage != null ? `${formatFr(bulletin.classAverage)} / 10` : '—' },
  ];
  const columnWidth = CONTENT_W / columns.length;
  columns.forEach((column, index) => {
    const x = MARGIN + columnWidth * index;
    if (index > 0) {
      canvas.line(x, y + 10, x, y + summaryHeight - 10, COLORS.border, 0.8);
    }
    canvas.text(column.label, x + 14, y + 22, {
      size: 7.5,
      bold: true,
      color: COLORS.muted,
    });
    canvas.text(column.value, x + 14, y + 46, {
      size: 14,
      bold: true,
      color: COLORS.primaryDark,
      maxWidth: columnWidth - 28,
    });
  });
  y += summaryHeight + 26;

  // Appréciation.
  const appreciationLabel = bulletin.appreciation.label;
  const labelWidth = textWidth(appreciationLabel, 12, true);
  const commentX = MARGIN + Math.max(labelWidth + 10, 110);
  const commentWidth = PAGE_W - MARGIN - commentX;
  const commentLines = wrapText(`— ${bulletin.appreciation.comment}`, commentWidth, 10);
  if (y + 20 + Math.max(1, commentLines.length) * 14 > PAGE_H - 56) {
    y = drawContinuationPage(canvas, bulletin);
  }
  canvas.text('APPRÉCIATION', MARGIN, y, {
    size: 8,
    bold: true,
    color: COLORS.muted,
  });
  y += 20;
  canvas.text(appreciationLabel, MARGIN, y, {
    size: 12,
    bold: true,
    color: COLORS.primaryDark,
  });
  commentLines.forEach((line, index) => {
    canvas.text(line, commentX, y + index * 14, { size: 10, color: COLORS.ink });
  });
  y += Math.max(0, commentLines.length - 1) * 14 + 26;

  // Observations (reportées sur une page de suite si nécessaire).
  const observationLines = wrapText(bulletin.observation || '—', CONTENT_W, 10);
  let remainingObservations = observationLines.length ? observationLines : ['—'];
  let observationTitle = 'OBSERVATIONS';
  if (y + 18 + 14 > PAGE_H - 56) {
    y = drawContinuationPage(canvas, bulletin);
  }
  while (remainingObservations.length) {
    canvas.text(observationTitle, MARGIN, y, {
      size: 8,
      bold: true,
      color: COLORS.muted,
    });
    y += 18;
    const maxLines = Math.max(1, Math.floor((PAGE_H - 56 - y) / 14));
    const chunk = remainingObservations.slice(0, maxLines);
    chunk.forEach((line, index) => {
      canvas.text(line, MARGIN, y + index * 14, {
        size: 10,
        color: bulletin.observation ? COLORS.ink : COLORS.muted,
      });
    });
    y += chunk.length * 14;
    remainingObservations = remainingObservations.slice(maxLines);
    if (remainingObservations.length) {
      y = drawContinuationPage(canvas, bulletin);
      observationTitle = 'OBSERVATIONS (suite)';
    }
  }
  y += 10;

  if (!drawSignatureBlock(canvas, y)) {
    y = drawContinuationPage(canvas, bulletin);
    drawSignatureBlock(canvas, y);
  }
}

function addFooters(canvas, dateLabel) {
  const total = canvas.pages.length;
  canvas.pages.forEach((pageOps, index) => {
    // Coordonnées PDF (origine en bas à gauche) : pied de page à 32-46 pt du bas.
    const yLine = 46;
    const yText = 32;
    pageOps.push(
      `${pdfNumber(COLORS.border[0])} ${pdfNumber(COLORS.border[1])} ${pdfNumber(COLORS.border[2])} RG `
      + `0.8 w ${pdfNumber(MARGIN)} ${pdfNumber(yLine)} m ${pdfNumber(PAGE_W - MARGIN)} ${pdfNumber(yLine)} l S`,
    );
    const leftText = `Généré le ${dateLabel} · Gestionnaire de Notes`;
    pageOps.push(
      `${pdfNumber(COLORS.muted[0])} ${pdfNumber(COLORS.muted[1])} ${pdfNumber(COLORS.muted[2])} rg `
      + `BT /F1 7.5 Tf ${pdfNumber(MARGIN)} ${pdfNumber(yText)} Td (${pdfEscapeText(leftText)}) Tj ET`,
    );
    const pageLabel = `Page ${index + 1} / ${total}`;
    const pageX = PAGE_W - MARGIN - textWidth(pageLabel, 7.5);
    pageOps.push(
      `BT /F1 7.5 Tf ${pdfNumber(pageX)} ${pdfNumber(yText)} Td (${pdfEscapeText(pageLabel)}) Tj ET`,
    );
  });
}

function buildPdfFile(pages, meta = {}) {
  const objects = [];
  const setObject = (id, content) => {
    objects[id] = content;
  };
  const pageIds = [];
  const firstPageId = 5;
  pages.forEach((_, index) => pageIds.push(firstPageId + index * 2));
  const infoId = firstPageId + pages.length * 2;

  setObject(1, '<< /Type /Catalog /Pages 2 0 R >>');
  setObject(2, `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`);
  setObject(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  setObject(4, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');

  pages.forEach((ops, index) => {
    const content = ops.join('\n');
    const pageId = pageIds[index];
    const contentId = pageId + 1;
    setObject(
      pageId,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pdfNumber(PAGE_W)} ${pdfNumber(PAGE_H)}] `
      + `/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId} 0 R >>`,
    );
    setObject(contentId, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  });

  const date = meta.date instanceof Date ? meta.date : new Date();
  const stamp = `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}`
    + `${String(date.getDate()).padStart(2, '0')}${String(date.getHours()).padStart(2, '0')}`
    + `${String(date.getMinutes()).padStart(2, '0')}${String(date.getSeconds()).padStart(2, '0')}`;
  setObject(
    infoId,
    `<< /Title (${pdfEscapeText(meta.title || 'Bulletins scolaires')}) `
    + `/Producer (${pdfEscapeText('Gestionnaire de Notes')}) /CreationDate (D:${stamp}) >>`,
  );

  let pdf = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n';
  const offsets = [];
  for (let id = 1; id <= infoId; id += 1) {
    offsets[id] = pdf.length;
    pdf += `${id} 0 obj\n${objects[id]}\nendobj\n`;
  }
  const xrefOffset = pdf.length;
  pdf += `xref\n0 ${infoId + 1}\n0000000000 65535 f \n`;
  for (let id = 1; id <= infoId; id += 1) {
    pdf += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${infoId + 1} /Root 1 0 R /Info ${infoId} 0 R >>\n`
    + `startxref\n${xrefOffset}\n%%EOF\n`;

  const bytes = new Uint8Array(pdf.length);
  for (let index = 0; index < pdf.length; index += 1) {
    bytes[index] = pdf.charCodeAt(index) & 0xFF;
  }
  return bytes;
}

/** Construit le PDF des bulletins pour la sélection courante (ou un élève). */
export function buildBulletinsPdfBytes(state, options = {}) {
  const bulletins = buildBulletins(state, options);
  if (!bulletins.length) throw new Error('Aucun élève à imprimer dans cette sélection.');
  const now = options.now instanceof Date ? options.now : new Date();
  const dateLabel = formatDateFr(now);
  const canvas = createCanvas();
  bulletins.forEach((bulletin, index) => {
    if (index > 0) canvas.newPage();
    drawBulletin(canvas, bulletin);
  });
  addFooters(canvas, dateLabel);
  return buildPdfFile(canvas.pages, { date: now, title: 'Bulletins scolaires' });
}

export function buildBulletinsPdf(state, options = {}) {
  const bytes = buildBulletinsPdfBytes(state, options);
  return new Blob([bytes], { type: 'application/pdf' });
}

function slug(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'ecole';
}

export function bulletinFilename(state, options = {}) {
  const now = options.now instanceof Date ? options.now : new Date();
  const day = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}`
    + `${String(now.getDate()).padStart(2, '0')}`;
  const year = String(state.activeYear || '').replace(/[^0-9-]/g, '');
  if (options.studentId != null && options.studentId !== '') {
    const student = (state.students || []).find(
      (item) => Number(item.id) === Number(options.studentId),
    );
    return `bulletin-${slug(student?.name || 'eleve')}${year ? `-${year}` : ''}-${day}.pdf`;
  }
  const scope = state.classFilter === 'all'
    ? 'ecole'
    : slug(classNameById(state.classFilter, state));
  return `bulletins-${scope}${year ? `-${year}` : ''}-${day}.pdf`;
}
