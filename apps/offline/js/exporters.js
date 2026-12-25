import {
  scopeSubjects,
  subjectsForClass,
  subjectForColumn,
  normalizeScale,
} from './subjects.js';

function isNativeCapacitor() {
  return typeof window !== 'undefined' && !!window.Capacitor &&
    typeof window.Capacitor.isNativePlatform === 'function' &&
    window.Capacitor.isNativePlatform();
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || '').split(',')[1] || '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export async function downloadBlob(filename, content, mime) {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mime });

  // Dans l'APK, la WebView ne gère pas les <a download> : on passe par le plugin natif.
  if (isNativeCapacitor()) {
    const plugin = window.Capacitor?.Plugins?.GdnFiles;
    if (!plugin || typeof plugin.save !== 'function') {
      throw new Error('Plugin GdnFiles indisponible dans cette application');
    }
    await plugin.save({ name: filename, base64: await blobToBase64(blob), mime });
    return;
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function stamp() {
  return new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
}

function xmlEscape(value) {
  return String(value ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/\r/g, '&#13;')
    .replace(/\n/g, '&#10;');
}

function colLetter(n) {
  let s = '';
  while (n > 0) {
    n--;
    s = String.fromCharCode(65 + (n % 26)) + s;
    n = Math.floor(n / 26);
  }
  return s;
}

/* ------------------------------ Modèle de cellules ------------------------------ */

function cell(v, style = 'Default', type, formula, mergeAcross = 0) {
  return { v, style, type, formula, mergeAcross };
}

function makeSheet(name, rows, opts = {}) {
  const cols = opts.cols || Math.max(1, ...rows.map((r) => r.length));
  const grid = [];
  const merges = [];

  rows.forEach((row, rIdx) => {
    const line = [];
    let coveredUntil = -1;
    row.forEach((raw, i) => {
      if (i <= coveredUntil) return;
      const c = raw === undefined || raw === null ? cell('') : (typeof raw === 'object' ? raw : cell(raw));
      line[i] = c;
      if (c.mergeAcross) {
        merges.push({ r: rIdx + 1, c: i + 1, span: c.mergeAcross + 1 });
        coveredUntil = i + c.mergeAcross;
      }
    });
    grid.push(line);
  });

  return {
    name,
    grid,
    cols,
    widths: opts.widths || [],
    heights: opts.heights || {},
    freeze: opts.freeze || null,
    tabColor: opts.tabColor || null,
    merges,
    rowCount: rows.length,
  };
}

function formulaToA1(f, col, row) {
  if (typeof f === 'string') return f.replace(/^=/, '');
  if (f && f.kind === 'total') {
    return f.n > 0 ? `SUM(${colLetter(col - f.n)}${row}:${colLetter(col - 1)}${row})` : '0';
  }
  if (f && f.kind === 'averageOfSubjects') {
    // Moyenne générale sur 10, avec le barème et le coefficient de chaque classe.
    if (!(f.n > 0)) return '0';
    const scales = f.scales && f.scales.length === f.n ? f.scales : Array(f.n).fill(20);
    const coefs = f.coefs && f.coefs.length === f.n
      ? f.coefs
      : scales.map((scale) => (scale === 10 ? 1 : 2));
    const nums = [];
    const weights = [];
    for (let i = 0; i < f.n; i += 1) {
      const ref = `${colLetter(col - f.n - 1 + i)}${row}`;
      const scale = scales[i] === 10 ? 10 : 20;
      const coef = Number(coefs[i]) > 0 ? Number(coefs[i]) : 0;
      nums.push(`IF(ISNUMBER(${ref}),${ref}/${scale}*10*${coef},0)`);
      weights.push(`IF(ISNUMBER(${ref}),${coef},0)`);
    }
    return `IF(SUM(${weights.join(',')})=0,"",MIN(10,SUM(${nums.join(',')})/SUM(${weights.join(',')})))`;
  }
  return '';
}

/* --------------------------------- Styles XLSX -------------------------------- */

const STYLE_DEFS = [
  { id: 'Default', font: { name: 'Arial', size: 11 }, align: { h: 'Left', v: 'Center' } },
  { id: 'hdr', font: { name: 'Arial', size: 11, bold: true, color: 'FFFFFF' }, fill: '2E75B6', border: 'FFFFFF', align: { h: 'Center', v: 'Center', wrap: true } },
  { id: 'hdrTotal', font: { name: 'Arial', size: 11, bold: true, color: 'FFFFFF' }, fill: '1F4E79', border: 'FFFFFF', align: { h: 'Center', v: 'Center' } },
  { id: 'hdrAvg', font: { name: 'Arial', size: 11, bold: true, color: 'FFFFFF' }, fill: '375623', border: 'FFFFFF', align: { h: 'Center', v: 'Center' } },
  { id: 'hdrRank', font: { name: 'Arial', size: 11, bold: true, color: 'FFFFFF' }, fill: 'C55A11', border: 'FFFFFF', align: { h: 'Center', v: 'Center' } },
  { id: 'hdrObs', font: { name: 'Arial', size: 11, bold: true, color: 'FFFFFF' }, fill: '1F4E79', border: 'FFFFFF', align: { h: 'Center', v: 'Center' } },

  { id: 'data', font: { name: 'Calibri', size: 11 }, border: 'B8CCE4', align: { h: 'Left', v: 'Center' } },
  { id: 'dataF', font: { name: 'Calibri', size: 11, color: 'FF0000' }, border: 'B8CCE4', align: { h: 'Left', v: 'Center' } },
  { id: 'dataCtr', font: { name: 'Calibri', size: 11 }, border: 'B8CCE4', align: { h: 'Center', v: 'Center' } },
  { id: 'idx1', font: { name: 'Arial', size: 11 }, fill: 'FFFFFF', border: 'B8CCE4', align: { h: 'Center', v: 'Center' } },
  { id: 'idx2', font: { name: 'Arial', size: 11 }, fill: 'DEEAF1', border: 'B8CCE4', align: { h: 'Center', v: 'Center' } },

  { id: 'total1', font: { name: 'Arial', size: 11, bold: true }, fill: 'BDD7EE', border: 'B8CCE4', align: { h: 'Center', v: 'Center' }, numfmt: '0.00' },
  { id: 'total2', font: { name: 'Arial', size: 11, bold: true }, fill: 'A9C4E0', border: 'B8CCE4', align: { h: 'Center', v: 'Center' }, numfmt: '0.00' },
  { id: 'avg1', font: { name: 'Arial', size: 11, bold: true }, fill: 'E2EFDA', border: 'B8CCE4', align: { h: 'Center', v: 'Center' }, numfmt: '0.00' },
  { id: 'avg2', font: { name: 'Arial', size: 11, bold: true }, fill: 'C6E0B4', border: 'B8CCE4', align: { h: 'Center', v: 'Center' }, numfmt: '0.00' },
  { id: 'rank1', font: { name: 'Arial', size: 11, bold: true }, fill: 'FCE4D6', border: 'B8CCE4', align: { h: 'Center', v: 'Center' } },
  { id: 'rank2', font: { name: 'Arial', size: 11, bold: true }, fill: 'F4B084', border: 'B8CCE4', align: { h: 'Center', v: 'Center' } },
  { id: 'note', font: { name: 'Arial', size: 9 }, fill: 'E2EFDA', border: 'B8CCE4', align: { h: 'Left', v: 'Top', wrap: true } },

  { id: 'resData1', font: { name: 'Calibri', size: 11 }, fill: 'DEEAF1', border: 'B8CCE4', align: { h: 'Left', v: 'Center' } },
  { id: 'resData2', font: { name: 'Calibri', size: 11 }, fill: 'FFFFFF', border: 'B8CCE4', align: { h: 'Left', v: 'Center' } },
  { id: 'resData1F', font: { name: 'Calibri', size: 11, color: 'FF0000' }, fill: 'DEEAF1', border: 'B8CCE4', align: { h: 'Left', v: 'Center' } },
  { id: 'resData2F', font: { name: 'Calibri', size: 11, color: 'FF0000' }, fill: 'FFFFFF', border: 'B8CCE4', align: { h: 'Left', v: 'Center' } },
  { id: 'resCtr1', font: { name: 'Calibri', size: 11 }, fill: 'DEEAF1', border: 'B8CCE4', align: { h: 'Center', v: 'Center' } },
  { id: 'resCtr2', font: { name: 'Calibri', size: 11 }, fill: 'FFFFFF', border: 'B8CCE4', align: { h: 'Center', v: 'Center' } },

  { id: 'title', font: { name: 'Arial', size: 16, bold: true, color: 'FFFFFF' }, fill: '375623', align: { h: 'Center', v: 'Center' } },
  { id: 'sub', font: { name: 'Arial', size: 9, italic: true, color: '7030A0' }, fill: 'EAD1F7', align: { h: 'Center', v: 'Center' } },
  { id: 'warnResults', font: { name: 'Arial', size: 9, italic: true, color: '808080' }, fill: 'F2F2F2', align: { h: 'Center', v: 'Center' } },

  { id: 'cfgTitle', font: { name: 'Arial', size: 14, bold: true, color: 'FFFFFF' }, fill: '1F4E79', border: 'B8CCE4', align: { h: 'Center', v: 'Center' } },
  { id: 'cfgLabel', font: { name: 'Arial', size: 10, bold: true }, fill: 'BDD7EE', border: 'B8CCE4', align: { h: 'Left', v: 'Center' } },
  { id: 'cfgCount', font: { name: 'Arial', size: 14, bold: true, color: 'C00000' }, fill: 'FFFF00', border: 'B8CCE4', align: { h: 'Center', v: 'Center' } },
  { id: 'cfgNote', font: { name: 'Arial', size: 9, italic: true, color: '7030A0' }, align: { h: 'Left', v: 'Center' } },
  { id: 'cfgSection', font: { name: 'Arial', size: 11, bold: true, color: 'FFFFFF' }, fill: '2E75B6', border: 'B8CCE4', align: { h: 'Left', v: 'Center' } },
  { id: 'cfgSubject', font: { name: 'Arial', size: 11, color: '444444' }, fill: 'F0F0F0', border: 'B8CCE4', align: { h: 'Center', v: 'Center' } },
  { id: 'cfgValue', font: { name: 'Arial', size: 10 }, fill: 'FFFFFF', border: 'B8CCE4', align: { h: 'Left', v: 'Center' } },
  { id: 'cfgWarn', font: { name: 'Arial', size: 9, italic: true, color: 'C00000' }, fill: 'FFF2CC', border: 'B8CCE4', align: { h: 'Left', v: 'Top', wrap: true } },
];

function buildStylesPart() {
  const fontIds = new Map();
  const fillIds = new Map();
  const borderIds = new Map();
  const fonts = [];
  const fills = [
    '<fill><patternFill patternType="none"/></fill>',
    '<fill><patternFill patternType="gray125"/></fill>',
  ];
  const borders = ['<border><left/><right/><top/><bottom/><diagonal/></border>'];

  const addFont = (f) => {
    const key = JSON.stringify(f);
    if (fontIds.has(key)) return fontIds.get(key);
    const id = fonts.length;
    fontIds.set(key, id);
    fonts.push(
      '<font>' +
      (f.bold ? '<b/>' : '') +
      (f.italic ? '<i/>' : '') +
      (f.color ? `<color rgb="FF${f.color}"/>` : '') +
      `<sz val="${f.size || 11}"/>` +
      `<name val="${f.name || 'Arial'}"/>` +
      '</font>'
    );
    return id;
  };

  const addFill = (color) => {
    if (!color) return 0;
    if (fillIds.has(color)) return fillIds.get(color);
    const id = fills.length;
    fillIds.set(color, id);
    fills.push(`<fill><patternFill patternType="solid"><fgColor rgb="FF${color}"/><bgColor indexed="64"/></patternFill></fill>`);
    return id;
  };

  const addBorder = (color) => {
    if (!color) return 0;
    if (borderIds.has(color)) return borderIds.get(color);
    const id = borders.length;
    borderIds.set(color, id);
    const side = (pos) => `<${pos} style="thin"><color rgb="FF${color}"/></${pos}>`;
    borders.push(`<border>${side('left')}${side('right')}${side('top')}${side('bottom')}<diagonal/></border>`);
    return id;
  };

  const xfIndex = {};
  let xfCounter = 0;
  const xfs = STYLE_DEFS.map((d) => {
    const font = d.font || STYLE_DEFS[0].font;
    const fontId = addFont(font);
    const fillId = addFill(d.fill);
    const borderId = addBorder(d.border);
    const numFmtId = d.numfmt === '0.00' ? 2 : 0;
    const a = d.align || {};
    const alignAttrs =
      (a.h ? ` horizontal="${a.h.toLowerCase()}"` : '') +
      (a.v ? ` vertical="${a.v.toLowerCase()}"` : '') +
      (a.wrap ? ' wrapText="1"' : '');
    xfIndex[d.id] = xfCounter++;
    return `<xf numFmtId="${numFmtId}" fontId="${fontId}" fillId="${fillId}" borderId="${borderId}" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyNumberFormat="1" applyAlignment="1"><alignment${alignAttrs}/></xf>`;
  });

  const xml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    `<fonts count="${fonts.length}">${fonts.join('')}</fonts>` +
    `<fills count="${fills.length}">${fills.join('')}</fills>` +
    `<borders count="${borders.length}">${borders.join('')}</borders>` +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    `<cellXfs count="${xfs.length}">${xfs.join('')}</cellXfs>` +
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
    '<dxfs count="0"/>' +
    '</styleSheet>';

  return { xml, xfIndex };
}

/* -------------------------------- Feuilles XLSX -------------------------------- */

const TAB_HEX = { 49: '003366', 50: '339966', 53: '993300' };

function buildWorksheetXml(sheet, xfIndex, index) {
  const ref = (col, row) => `${colLetter(col)}${row}`;
  const cols = sheet.widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('');
  const rowsXml = sheet.grid.map((line, rIdx) => {
    const row = rIdx + 1;
    const height = sheet.heights[row];
    const heightAttr = height ? ` ht="${height}" customHeight="1"` : '';
    const cells = line.map((c, i) => {
      if (!c) return '';
      const col = i + 1;
      const r = ref(col, row);
      const s = xfIndex[c.style] ?? 0;
      const sAttr = s ? ` s="${s}"` : '';
      if (c.formula) {
        return `<c r="${r}"${sAttr}><f>${xmlEscape(formulaToA1(c.formula, col, row))}</f><v>${xmlEscape(c.v)}</v></c>`;
      }
      if (c.v === '' || c.v == null) return `<c r="${r}"${sAttr}/>`;
      if (typeof c.v === 'number') return `<c r="${r}"${sAttr}><v>${c.v}</v></c>`;
      return `<c r="${r}"${sAttr} t="inlineStr"><is><t xml:space="preserve">${xmlEscape(c.v)}</t></is></c>`;
    }).join('');
    return `<row r="${row}"${heightAttr}>${cells}</row>`;
  }).join('');

  const dim = `A1:${colLetter(sheet.cols)}${Math.max(1, sheet.rowCount)}`;
  const tab = sheet.tabColor && TAB_HEX[sheet.tabColor]
    ? `<sheetPr><tabColor rgb="FF${TAB_HEX[sheet.tabColor]}"/></sheetPr>`
    : '';

  let views = '<sheetViews><sheetView workbookViewId="0"><selection activeCell="A1" sqref="A1"/></sheetView>';
  if (sheet.freeze) {
    const topCell = ref(sheet.freeze.x + 1, sheet.freeze.y + 1);
    views = '<sheetViews><sheetView workbookViewId="0">' +
      `<pane xSplit="${sheet.freeze.x}" ySplit="${sheet.freeze.y}" topLeftCell="${topCell}" activePane="bottomRight" state="frozen"/>` +
      '<selection pane="topRight"/><selection pane="bottomLeft"/>' +
      `<selection pane="bottomRight" activeCell="${topCell}" sqref="${topCell}"/>` +
      '</sheetView>';
  }
  views += '</sheetViews>';

  const merges = sheet.merges.length
    ? `<mergeCells count="${sheet.merges.length}">${sheet.merges.map((m) => `<mergeCell ref="${ref(m.c, m.r)}:${ref(m.c + m.span - 1, m.r)}"/>`).join('')}</mergeCells>`
    : '';

  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    tab + `<dimension ref="${dim}"/>` + views +
    `<sheetFormatPr defaultRowHeight="15"/>` +
    `<cols>${cols}</cols>` +
    `<sheetData>${rowsXml}</sheetData>` +
    merges +
    '</worksheet>';
}

/* -------------------------------- ZIP (stockage) ------------------------------- */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(data) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

function zipStore(files) {
  const enc = new TextEncoder();
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const file of files) {
    const name = enc.encode(file.name);
    const data = file.data instanceof Uint8Array ? file.data : enc.encode(file.data);
    const crc = crc32(data);

    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034B50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0, true);
    lv.setUint16(8, 0, true);
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0x0021, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, name.length, true);
    lv.setUint16(28, 0, true);
    local.set(name, 30);
    localParts.push(local, data);

    const central = new Uint8Array(46 + name.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014B50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0x0021, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, name.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    central.set(name, 46);
    centralParts.push(central);

    offset += local.length + data.length;
  }

  const centralSize = centralParts.reduce((a, c) => a + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054B50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  return new Blob(
    [...localParts, ...centralParts, end],
    { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }
  );
}

function buildXlsx(sheets) {
  const { xml: stylesXml, xfIndex } = buildStylesPart();
  const files = [];

  const contentTypes =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
    sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('') +
    '</Types>';

  const rootRels =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
    '</Relationships>';

  const workbookXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    '<bookViews><workbookView/></bookViews>' +
    '<sheets>' +
    sheets.map((s, i) => `<sheet name="${xmlEscape(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') +
    '</sheets>' +
    '<calcPr calcId="124519" fullCalcOnLoad="1"/>' +
    '</workbook>';

  const workbookRels =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('') +
    `<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
    '</Relationships>';

  files.push(
    { name: '[Content_Types].xml', data: contentTypes },
    { name: '_rels/.rels', data: rootRels },
    { name: 'xl/workbook.xml', data: workbookXml },
    { name: 'xl/_rels/workbook.xml.rels', data: workbookRels },
    { name: 'xl/styles.xml', data: stylesXml }
  );
  sheets.forEach((s, i) => files.push({ name: `xl/worksheets/sheet${i + 1}.xml`, data: buildWorksheetXml(s, xfIndex, i) }));

  return zipStore(files);
}

/* --------------------------------- Feuilles métier ------------------------------ */

function averageComparator(stats) {
  return (a, b) => {
    const av = stats.studentStats[a.id]?.average;
    const bv = stats.studentStats[b.id]?.average;
    if (av == null && bv == null) return a.name.localeCompare(b.name, 'fr');
    if (av == null) return 1;
    if (bv == null) return -1;
    if (Math.abs(av - bv) < 0.0001) return a.name.localeCompare(b.name, 'fr');
    return bv - av;
  };
}

function computeRanks(state, stats) {
  const ordered = [...state.students].sort(averageComparator(stats));
  const ranks = {};
  let lastAvg = null;
  let lastRank = 0;
  ordered.forEach((s, i) => {
    const avg = stats.studentStats[s.id]?.average;
    if (avg == null) {
      ranks[s.id] = '';
    } else {
      if (lastAvg == null || Math.abs(avg - lastAvg) >= 0.0001) lastRank = i + 1;
      ranks[s.id] = lastRank;
      lastAvg = avg;
    }
  });
  return { ranks, ordered };
}

function subjectValues(state, stats, columns, student) {
  return columns.map((column) => {
    const subject = subjectForColumn(state, student, column);
    const value = subject ? stats.studentStats[student.id]?.perSubject[subject.id] : null;
    return value == null ? null : Number(value);
  });
}

function rowSubjectMeta(state, student, columns) {
  return columns.map((column) => {
    const subject = subjectForColumn(state, student, column);
    return {
      scale: normalizeScale(subject?.scale ?? column.scale),
      coefficient: subject && subject.counts !== false ? subject.coefficient : 0,
    };
  });
}

function exportColumns(state) {
  return scopeSubjects(state, state.classFilter);
}

function classLabel(state, student) {
  const klass = (state.classes || []).find((item) => item.id === Number(student.class_id));
  return klass ? klass.name : 'Non affecté';
}

function formatBirthdate(value) {
  if (!value) return '';
  const parts = String(value).split('-');
  if (parts.length !== 3) return value;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function sexLabel(value) {
  if (value === 'F') return 'F';
  if (value === 'M') return 'M';
  return '';
}

function scopeTitle(state) {
  const scope = state.scopeLabel || 'Toute l’école';
  return state.activeYear ? `${scope} — ${state.activeYear}` : scope;
}

const TARGET_SCALE = 10;

function nameColumnWidth(state) {
  const longest = (state.students || []).reduce(
    (max, student) => Math.max(max, String(student.name || '').length),
    0,
  );
  // Laisse assez de place pour afficher les noms et prénoms complets dans Excel.
  return Math.max(29, Math.min(105, longest + 4));
}

function birthplaceColumnWidth(state) {
  const longest = (state.students || []).reduce(
    (max, student) => Math.max(max, String(student.birthplace || '').length),
    0,
  );
  return Math.max(18, Math.min(45, longest + 4));
}

function buildNotesSheet(state, stats, ranks) {
  const columns = exportColumns(state);
  const n = columns.length;
  const totalCols = 10 + n;
  const noteIndex = totalCols + 1;
  const ordered = [...state.students].sort((a, b) => a.name.localeCompare(b.name, 'fr'));

  const headers = [
    cell('N°', 'hdr'), cell('Noms & Prénoms', 'hdr'), cell('Classe', 'hdr'),
    cell('Date de\nNaissance', 'hdr'), cell('Lieu de\nNaissance', 'hdr'), cell('Sexe', 'hdr'),
    ...columns.map((column) => cell(
      column.scale ? `${column.name} (/${column.scale})` : column.name,
      'hdr',
    )),
    cell('Total brut', 'hdrTotal'), cell(`Moyenne /${TARGET_SCALE}`, 'hdrAvg'), cell('Rang', 'hdrRank'), cell('Observation', 'hdrObs'),
  ];

  const notes = [
    `3. Moyenne générale sur ${TARGET_SCALE} : moyenne de la matière ramenée sur 10, pondérée par le coefficient défini pour la matière dans la classe.`,
    '4. Les élèves sont triés par nom dans cette feuille.',
    '5. Le classement par moyenne figure dans la feuille Résultats.',
    '6. Total brut = somme des moyennes de matières, sans conversion de barème.',
    '7. Barèmes, coefficients et arrondis sont définis par classe (feuille Configuration).',
    'ATTENTION : Ne jamais modifier manuellement les colonnes Total, Moyenne ou Rang.',
  ];

  const headerRow = [...headers];
  headerRow[noteIndex] = cell(notes[0], 'note', 'String', null, 1);
  const rows = [headerRow];

  ordered.forEach((s, i) => {
    const vals = subjectValues(state, stats, columns, s);
    const meta = rowSubjectMeta(state, s, columns);
    const scales = meta.map((item) => item.scale);
    const coefs = meta.map((item) => item.coefficient);
    const total = vals.reduce((sum, value) => sum + (value ?? 0), 0);
    const avg = stats.studentStats[s.id]?.average;
    const even = i % 2 === 0;
    const row = [
      cell(i + 1, even ? 'idx1' : 'idx2'),
      cell(s.name, s.sex === 'F' ? 'dataF' : 'data'),
      cell(classLabel(state, s), 'dataCtr'),
      cell(formatBirthdate(s.birthdate), 'dataCtr'),
      cell(s.birthplace || '', 'dataCtr'),
      cell(sexLabel(s.sex), 'dataCtr'),
      ...vals.map((v) => (v == null ? cell('', 'dataCtr') : cell(v, 'dataCtr'))),
      cell(total, even ? 'total1' : 'total2', 'Number', { kind: 'total', n }),
      cell(avg == null ? '' : avg, even ? 'avg1' : 'avg2', 'Number', avg == null ? null : { kind: 'averageOfSubjects', n, scales, coefs }),
      cell(ranks[s.id] ?? '', even ? 'rank1' : 'rank2'),
      cell(s.notes || '', 'data'),
    ];
    if (i + 1 < notes.length) row[noteIndex] = cell(notes[i + 1], 'note', 'String', null, 1);
    rows.push(row);
  });

  return makeSheet('Notes', rows, {
    cols: Math.max(totalCols, noteIndex + 2),
    widths: [6, nameColumnWidth(state), 14, 13, birthplaceColumnWidth(state), 8, ...columns.map(() => 11), 10, 10, 8, 23, 3, 38, 12],
    heights: { 1: 30 },
    freeze: { x: 3, y: 2 },
    tabColor: 49,
  });
}

function buildResultsSheet(state, stats, ranks) {
  const columns = exportColumns(state);
  const n = columns.length;
  const totalCols = 10 + n;
  const ordered = [...state.students].sort(averageComparator(stats));

  const headers = [
    cell('N°', 'hdr'), cell('Noms & Prénoms', 'hdr'), cell('Classe', 'hdr'),
    cell('Date de\nNaissance', 'hdr'), cell('Lieu de\nNaissance', 'hdr'), cell('Sexe', 'hdr'),
    ...columns.map((column) => cell(
      column.scale ? `${column.name} (/${column.scale})` : column.name,
      'hdr',
    )),
    cell('Total brut', 'hdrTotal'), cell(`Moyenne /${TARGET_SCALE}`, 'hdrAvg'), cell('Rang', 'hdrRank'), cell('Observation', 'hdrObs'),
  ];

  const rows = [];
  rows.push([cell(`GESTIONNAIRE DE NOTES - RESULTATS - ${scopeTitle(state)}`, 'title', 'String', null, totalCols - 1)]);
  rows.push([cell(`Moyenne générale /${TARGET_SCALE} | Feuille de resultats consolides | Genere le ${new Date().toLocaleDateString('fr-FR')}`, 'sub', 'String', null, totalCols - 1)]);
  rows.push([]);
  rows.push([cell('ATTENTION : Cette feuille est un instantane en LECTURE SEULE - Elle ne se met pas a jour automatiquement. Reexportez apres modification des notes.', 'warnResults', 'String', null, totalCols - 1)]);
  rows.push([]);
  rows.push([]);
  rows.push(headers);

  ordered.forEach((s, i) => {
    const vals = subjectValues(state, stats, columns, s);
    const meta = rowSubjectMeta(state, s, columns);
    const scales = meta.map((item) => item.scale);
    const coefs = meta.map((item) => item.coefficient);
    const total = vals.reduce((sum, value) => sum + (value ?? 0), 0);
    const avg = stats.studentStats[s.id]?.average;
    const even = i % 2 === 0;
    const textStyle = even ? 'resData1' : 'resData2';
    const nameStyle = s.sex === 'F' ? (even ? 'resData1F' : 'resData2F') : textStyle;
    const ctrStyle = even ? 'resCtr1' : 'resCtr2';
    rows.push([
      cell(i + 1, even ? 'idx2' : 'idx1'),
      cell(s.name, nameStyle),
      cell(classLabel(state, s), ctrStyle),
      cell(formatBirthdate(s.birthdate), ctrStyle),
      cell(s.birthplace || '', ctrStyle),
      cell(sexLabel(s.sex), ctrStyle),
      ...vals.map((v) => (v == null ? cell('', ctrStyle) : cell(v, ctrStyle))),
      cell(total, even ? 'total2' : 'total1', 'Number', { kind: 'total', n }),
      cell(avg == null ? '' : avg, even ? 'avg2' : 'avg1', 'Number', avg == null ? null : { kind: 'averageOfSubjects', n, scales, coefs }),
      cell(ranks[s.id] ?? '', even ? 'rank1' : 'rank2'),
      cell(s.notes || '', textStyle),
    ]);
  });

  return makeSheet('Résultats', rows, {
    cols: totalCols,
    widths: [6, nameColumnWidth(state), 14, 14, birthplaceColumnWidth(state), 8, ...columns.map(() => 11), 10, 10, 8, 23],
    heights: { 1: 38, 2: 20, 4: 18, 7: 30 },
    freeze: { x: 6, y: 6 },
    tabColor: 50,
  });
}

function buildConfigSheet(state) {
  const rows = [];
  const heights = { 1: 34.5 };

  const classes = (state.classes || []).filter((klass) => (
    state.classFilter !== 'all'
      ? String(klass.id) === String(state.classFilter)
      : (state.students || []).some((student) => Number(student.class_id) === klass.id)
  ));
  const subjectCount = classes.reduce(
    (total, klass) => total + subjectsForClass(state, klass.id).length,
    0,
  );

  rows.push([cell('CONFIGURATION DU SYSTEME', 'cfgTitle', 'String', null, 4)]);
  rows.push([
    cell('Année scolaire :', 'cfgLabel'),
    cell(state.activeYear || '—', 'cfgValue'),
    cell(state.scopeLabel || 'Toute l’école', 'cfgNote', 'String', null, 2),
  ]);
  rows.push([
    cell('Moyenne générale :', 'cfgLabel'),
    cell(TARGET_SCALE, 'cfgCount'),
    cell('Toujours exprimée sur 10 (plafonnée à 10)', 'cfgNote', 'String', null, 2),
  ]);
  rows.push([]);
  rows.push([
    cell('Matières dans le périmètre :', 'cfgLabel'),
    cell(subjectCount, 'cfgCount'),
    cell('Chaque matière est rattachée à une classe', 'cfgNote', 'String', null, 2),
  ]);
  rows.push([
    cell('Nombre d’élèves :', 'cfgLabel'),
    cell(state.students.length, 'cfgCount'),
    cell(`${state.scopeLabel || 'Toute l’école'} — ${state.activeYear || ''}`, 'cfgNote', 'String', null, 2),
  ]);
  rows.push([]);
  rows.push([cell('Matières par classe', 'cfgSection', 'String', null, 4)]);
  rows.push([
    cell('Classe', 'cfgSection'),
    cell('Matière', 'cfgSection'),
    cell('Barème', 'cfgSection'),
    cell('Coef.', 'cfgSection'),
    cell('Calcul', 'cfgSection'),
  ]);

  for (const klass of classes) {
    for (const subject of subjectsForClass(state, klass.id)) {
      const calculation = [
        subject.counts ? 'compte' : 'hors moyenne',
        subject.rounding ? `arrondi ${String(subject.rounding).replace('.', ',')}` : 'sans arrondi',
      ].join(' · ');
      rows.push([
        cell(klass.name, 'cfgValue'),
        cell(subject.name, 'cfgValue'),
        cell(`/${normalizeScale(subject.scale)}`, 'cfgSubject'),
        cell(subject.coefficient, 'cfgSubject'),
        cell(calculation, 'cfgNote'),
      ]);
    }
  }

  rows.push([]);
  rows.push([cell('Moyenne d’une matière = moyenne de ses notes, arrondie selon le réglage de la matière. Moyenne générale = somme des moyennes ramenées sur 10 et pondérées par leur coefficient, divisée par la somme des coefficients. Les matières hors moyenne sont ignorées. Chaque matière appartient à une seule classe ; un même intitulé peut exister dans plusieurs classes avec des barèmes différents. Les noms des élèves de sexe féminin sont affichés en rouge dans les feuilles Notes et Résultats.', 'cfgWarn', 'String', null, 4)]);
  rows.push([]);
  rows.push([cell('ATTENTION : après avoir modifié une matière, réexportez le classeur pour mettre à jour les feuilles Notes et Résultats.', 'cfgWarn', 'String', null, 4)]);

  return makeSheet('Configuration', rows, {
    cols: 5,
    widths: [18, 28, 10, 9, 34],
    heights,
    tabColor: 53,
  });
}

export async function exportResultsExcel(state, stats) {
  const blob = buildResultsWorkbook(state, stats);
  const scope = String(state.scopeLabel || 'ecole')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'ecole';
  const year = String(state.activeYear || '').replace(/[^0-9-]/g, '');
  const suffix = year ? `${scope}-${year}` : scope;
  return downloadBlob(`classement-notes-${suffix}-${stamp()}.xlsx`, blob, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
}

export function buildResultsWorkbook(state, stats) {
  const { ranks } = computeRanks(state, stats);
  return buildXlsx([
    buildNotesSheet(state, stats, ranks),
    buildResultsSheet(state, stats, ranks),
    buildConfigSheet(state),
  ]);
}
