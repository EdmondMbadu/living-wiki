import { strToU8, zipSync } from 'fflate';

export type ExportRow = {
  sessionId: string;
  version: string;
  name: string;
  email: string;
  submittedAt: string;
  summary: string;
  answers: Array<{ question: string; answer: string; discussion?: string }>;
};
export function exportCells(rows: ExportRow[]) {
  const discussions = rows.some((row) => row.answers.some((a) => a.discussion));
  return [
    [
      'Interview',
      'Question version',
      'Participant',
      'Email',
      'Submitted',
      'Summary',
      'Question',
      'Response',
      ...(discussions ? ['Discussion transcript'] : []),
    ],
    ...rows.flatMap((row) =>
      row.answers.map((a) => [
        row.sessionId,
        row.version,
        row.name,
        row.email,
        row.submittedAt,
        row.summary,
        a.question,
        a.answer,
        ...(discussions ? [a.discussion || ''] : []),
      ]),
    ),
  ];
}
export function csvData(cells: string[][]) {
  return (
    '\ufeff' +
    cells
      .map((row) =>
        row
          .map((value) => {
            const text = String(value || '');
            const safe = /^\s*[=+@-]|^[\r\n\t]/.test(text) ? "'" + text : text;
            return '"' + safe.replace(/"/g, '""') + '"';
          })
          .join(','),
      )
      .join('\r\n')
  );
}
function xml(value: string) {
  return String(value || '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
export function workbook(cells: string[][]) {
  const ns = 'http://schemas.openxmlformats.org',
    rel = ns + '/officeDocument/2006/relationships',
    sheet = ns + '/spreadsheetml/2006/main';
  const link = (type: string, target: string) =>
    strToU8(
      `<Relationships xmlns="${ns}/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/${type}" Target="${target}"/></Relationships>`,
    );
  const data = cells
    .map(
      (row) =>
        '<row>' +
        row
          .map(
            (value) =>
              '<c t="inlineStr"><is><t xml:space="preserve">' + xml(value) + '</t></is></c>',
          )
          .join('') +
        '</row>',
    )
    .join('');
  return zipSync({
    '[Content_Types].xml': strToU8(
      `<Types xmlns="${ns}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`,
    ),
    '_rels/.rels': link('officeDocument', 'xl/workbook.xml'),
    'xl/workbook.xml': strToU8(
      `<workbook xmlns="${sheet}" xmlns:r="${rel}"><sheets><sheet name="Confirmed responses" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    ),
    'xl/_rels/workbook.xml.rels': link('worksheet', 'worksheets/sheet1.xml'),
    'xl/worksheets/sheet1.xml': strToU8(
      `<worksheet xmlns="${sheet}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="5" width="25" customWidth="1"/><col min="6" max="9" width="56" customWidth="1"/></cols><sheetData>${data}</sheetData><autoFilter ref="A1:${cells[0]?.length > 8 ? 'I' : 'H'}${cells.length}"/></worksheet>`,
    ),
  });
}
export function saveExport(rows: ExportRow[], format: 'csv' | 'xlsx') {
  const cells = exportCells(rows),
    excel = format === 'xlsx';
  const blob = excel
    ? new Blob([new Uint8Array(workbook(cells))], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      })
    : new Blob([csvData(cells)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob),
    a = document.createElement('a');
  a.href = url;
  a.download = 'confirmed-interviews.' + format;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
