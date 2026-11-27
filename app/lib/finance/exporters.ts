/**
 * Client-side exports for finance tables and reports, without libraries:
 * CSV, a real .xlsx workbook (Office Open XML in an uncompressed zip) and print / Save as PDF.
 */

export interface ExportColumn { key: string; label: string; kind?: 'money' | 'number' | 'text' | 'date' | 'percent' }
export type ExportRow = Record<string, unknown>
export interface ExportSheet { title: string; subtitle?: string; columns: ExportColumn[]; rows: ExportRow[]; totals?: ExportRow }

const safeName = (s: string) => s.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'export'

function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

const plain = (v: unknown) => (v === null || v === undefined ? '' : typeof v === 'number' ? v : String(v))

// ------------------------------------------------------------------ CSV
export function exportCsv(sheet: ExportSheet) {
  const esc = (v: unknown) => {
    const s = String(plain(v))
    // Neutralise spreadsheet formulas in text cells (CSV injection).
    const t = /^[=+\-@\t\r]/.test(s) && typeof v !== 'number' ? `'${s}` : s
    return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t
  }
  const lines = [sheet.columns.map((c) => esc(c.label)).join(',')]
  for (const r of sheet.rows) lines.push(sheet.columns.map((c) => esc(r[c.key])).join(','))
  if (sheet.totals) lines.push(sheet.columns.map((c) => esc(sheet.totals![c.key])).join(','))
  // BOM so Excel opens UTF-8 correctly.
  download(new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }), `${safeName(sheet.title)}.csv`)
}

// ------------------------------------------------------------------ XLSX
const xmlEsc = (s: string) => s.replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c]!).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
const colName = (i: number) => {
  let s = ''
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s
  return s
}

function sheetXml(sheet: ExportSheet) {
  // Styles: 0 default, 1 bold header, 2 money #,##0.00, 3 bold money (totals), 4 title.
  const rows: string[] = []
  let r = 1
  const cell = (c: number, v: unknown, style: number, kind?: ExportColumn['kind']) => {
    const ref = `${colName(c)}${r}`
    if (v === null || v === undefined || v === '') return `<c r="${ref}" s="${style}"/>`
    if (typeof v === 'number' && kind !== 'text') return `<c r="${ref}" s="${style}"><v>${v}</v></c>`
    return `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${xmlEsc(String(v))}</t></is></c>`
  }
  rows.push(`<row r="${r}">${cell(0, sheet.title, 4)}</row>`)
  r++
  if (sheet.subtitle) {
    rows.push(`<row r="${r}">${cell(0, sheet.subtitle, 0)}</row>`)
    r++
  }
  r++
  rows.push(`<row r="${r}">${sheet.columns.map((c, i) => cell(i, c.label, 1)).join('')}</row>`)
  r++
  for (const row of sheet.rows) {
    rows.push(`<row r="${r}">${sheet.columns.map((c, i) => cell(i, row[c.key], c.kind === 'money' ? 2 : 0, c.kind)).join('')}</row>`)
    r++
  }
  if (sheet.totals) rows.push(`<row r="${r}">${sheet.columns.map((c, i) => cell(i, sheet.totals![c.key], c.kind === 'money' ? 3 : 1, c.kind)).join('')}</row>`)
  const cols = sheet.columns.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.kind === 'money' ? 18 : Math.min(40, Math.max(12, c.label.length + 4))}" customWidth="1"/>`).join('')
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols>${cols}</cols><sheetData>${rows.join('')}</sheetData></worksheet>`
}

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.00;[Red]\\(#,##0.00\\)"/></numFmts><fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="14"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="5"><xf/><xf fontId="1" applyFont="1"/><xf numFmtId="164" applyNumberFormat="1"/><xf numFmtId="164" fontId="1" applyNumberFormat="1" applyFont="1"/><xf fontId="2" applyFont="1"/></cellXfs></styleSheet>`

const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()
function crc32(data: Uint8Array) {
  let c = 0xffffffff
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]!) & 0xff]! ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

/** A zip with stored (uncompressed) entries — all an .xlsx needs. */
function zip(files: { name: string; text: string }[]) {
  const enc = new TextEncoder()
  const parts: Uint8Array[] = []
  const central: Uint8Array[] = []
  let offset = 0
  for (const f of files) {
    const name = enc.encode(f.name)
    const data = enc.encode(f.text)
    const crc = crc32(data)
    const local = new Uint8Array(30 + name.length)
    const lv = new DataView(local.buffer)
    lv.setUint32(0, 0x04034b50, true)
    lv.setUint16(4, 20, true)
    lv.setUint16(8, 0, true)
    lv.setUint32(14, crc, true)
    lv.setUint32(18, data.length, true)
    lv.setUint32(22, data.length, true)
    lv.setUint16(26, name.length, true)
    local.set(name, 30)
    parts.push(local, data)
    const cen = new Uint8Array(46 + name.length)
    const cv = new DataView(cen.buffer)
    cv.setUint32(0, 0x02014b50, true)
    cv.setUint16(4, 20, true)
    cv.setUint16(6, 20, true)
    cv.setUint32(16, crc, true)
    cv.setUint32(20, data.length, true)
    cv.setUint32(24, data.length, true)
    cv.setUint16(28, name.length, true)
    cv.setUint32(42, offset, true)
    cen.set(name, 46)
    central.push(cen)
    offset += local.length + data.length
  }
  const size = central.reduce((s, c) => s + c.length, 0)
  const end = new Uint8Array(22)
  const ev = new DataView(end.buffer)
  ev.setUint32(0, 0x06054b50, true)
  ev.setUint16(8, files.length, true)
  ev.setUint16(10, files.length, true)
  ev.setUint32(12, size, true)
  ev.setUint32(16, offset, true)
  return new Blob([...parts, ...central, end] as BlobPart[], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
}

export function exportXlsx(sheet: ExportSheet) {
  const name = xmlEsc(sheet.title.slice(0, 31).replace(/[\\/?*[\]:]/g, ' '))
  download(
    zip([
      { name: '[Content_Types].xml', text: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>` },
      { name: '_rels/.rels', text: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
      { name: 'xl/workbook.xml', text: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${name || 'Sheet1'}" sheetId="1" r:id="rId1"/></sheets></workbook>` },
      { name: 'xl/_rels/workbook.xml.rels', text: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
      { name: 'xl/styles.xml', text: STYLES },
      { name: 'xl/worksheets/sheet1.xml', text: sheetXml(sheet) },
    ]),
    `${safeName(sheet.title)}.xlsx`,
  )
}

// ------------------------------------------------------------------ print / PDF
/**
 * Prints the element marked `.print-area` (see main.css). "PDF" uses the same path: the browser's
 * print dialog with "Save as PDF" — the document title becomes the default file name.
 */
export function printArea(title: string) {
  const before = document.title
  document.title = title
  const restore = () => {
    document.title = before
    window.removeEventListener('afterprint', restore)
  }
  window.addEventListener('afterprint', restore)
  window.print()
}
