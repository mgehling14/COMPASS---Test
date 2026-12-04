import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'
import vm from 'node:vm'
import ts from 'typescript'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'

const source = new URL('./reporting/reportPdf.ts', import.meta.url)
const require = createRequire(source)
const module = { exports: {} }
const js = ts.transpileModule(readFileSync(source, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
vm.runInNewContext(js, { module, exports: module.exports, require: name => {
  if (!name.endsWith('?inline')) return require(name)
  const asset = new URL(name.split('?')[0], source)
  return 'data:application/octet-stream;base64,' + readFileSync(asset).toString('base64')
} })

test('a section heading and wrapped table head share a page with the first record', async () => {
  const blob = await module.exports.generateReportPdf({ title: 'Sample report', subtitle: '', sections: [
    { title: 'Background', paragraphs: [Array(34).fill('Introduction.').join('\n')] },
    { title: 'Section summary', headers: ['Key', 'Notes\nfor this record'], rows: [
      ['Initial record', Array(9).fill('A line of detail').join('\n')], ['Last record', 'Complete'],
    ] },
  ] })
  const task = getDocument({ data: new Uint8Array(await blob.arrayBuffer()), useSystemFonts: false })
  const doc = await task.promise
  try {
    assert.equal(doc.numPages, 2)
    const pages = []
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n)
      const { items } = await page.getTextContent()
      pages.push(items.map(item => item.str).join(' '))
    }
    assert.doesNotMatch(pages[0], /Section summary|for this record/)
    assert.match(pages[1], /Section summary.*for this record.*Initial record.*Last record/)
  } finally {
    await task.destroy()
  }
})

test('compact demographics keep all categories and the footer total on one page', async () => {
  const rows = [['Male', '4'], ['Female', '14'], ['Other', '2'], ['Unknown/Not Reported', '0'], ['Total', '20']]
  const blob = await module.exports.generateReportPdf({ title: 'SASP MUSKIE', subtitle: '', sections: [
    { title: 'Background', paragraphs: [Array(31).fill('Introduction.').join('\n')] },
    { title: 'Gender', headers: ['Gender', 'Total'], rows },
  ] })
  const task = getDocument({ data: new Uint8Array(await blob.arrayBuffer()), useSystemFonts: false })
  const doc = await task.promise
  try {
    assert.equal(doc.numPages, 2)
    const pages = []
    for (let n = 1; n <= doc.numPages; n++) {
      const { items } = await (await doc.getPage(n)).getTextContent()
      pages.push(items.map(item => item.str).join(' '))
    }
    assert.doesNotMatch(pages[0], /Gender|Unknown\/Not Reported/)
    assert.match(pages[1], /Gender.*Male.*Female.*Other.*Unknown\/Not Reported.*Total.*20/)
    assert.doesNotMatch(pages[1], /continued/)
  } finally {
    await task.destroy()
  }
})

test('wide tables keep every column together and preserve oversized cells', async () => {
  const headers = Array.from({ length: 13 }, (_, i) => 'Column-' + i)
  const rows = Array.from({ length: 4 }, (_, r) => headers.map((_, c) => 'R' + r + 'C' + c + '!'))
  rows[1][4] = Array.from({ length: 120 }, (_, i) => 'Detail-' + i + '!').join('\n')
  const blob = await module.exports.generateReportPdf({ title: 'Wide report', subtitle: '', sections: [{ title: 'Records', headers, rows }] })
  const task = getDocument({ data: new Uint8Array(await blob.arrayBuffer()), useSystemFonts: false })
  const doc = await task.promise
  try {
    assert.ok(doc.numPages >= 2)
    const pages = []
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n)
      const { items } = await page.getTextContent()
      for (const item of items.filter(i => i.str?.trim())) {
        const [x, y] = item.transform.slice(-2)
        assert.ok(x >= 39 && x + item.width <= page.view[2] - 39, 'line extends beyond the print margins')
        assert.ok(y >= 20 && y < page.view[3] - 20, 'line extends outside the printable page')
      }
      pages.push(items.map(item => item.str).join(' '))
    }
    const words = pages.join(' ').split(/\s+/)
    for (const row of rows) for (const value of row) {
      for (const line of value.split('\n')) assert.equal(words.filter(word => word === line).length, 1, line)
    }
  } finally {
    await task.destroy()
  }
})

test('nine-column demographics keeps REACH and Total in the same header and data rows', async () => {
  const headers = ['Ethnicity', 'Autumn House', 'DV Outreach', 'CAAFA Shelter', 'DVHEART', 'DVSTOP', 'Faith House', 'REACH Center', 'Total']
  const rows = [['Hispanic/Latino', '11', '86', '3', '1', '58', '70', '43', '242'], ['Total', '55', '409', '68', '7', '289', '192', '452', '1311']]
  const blob = await module.exports.generateReportPdf({ title: 'Agency Demographics', subtitle: '', sections: [{ title: 'Ethnicity', headers, rows }] })
  const task = getDocument({ data: new Uint8Array(await blob.arrayBuffer()), useSystemFonts: false })
  const doc = await task.promise
  try {
    assert.equal(doc.numPages, 1)
    const { items } = await (await doc.getPage(1)).getTextContent()
    const text = items.map(item => item.str).join(' ')
    assert.doesNotMatch(text, /Columns \d/)
    const reach = items.find(item => item.str === 'REACH Center')
    const outreach = items.find(item => item.str === 'DV Outreach')
    const totals = items.filter(item => item.str === 'Total')
    assert.ok(reach && outreach)
    assert.equal(reach.transform[5], outreach.transform[5], 'program headers must share the same header row')
    assert.ok(totals.some(item => item.transform[5] === reach.transform[5]), 'Total must remain alongside the program headers')
    const firstValue = items.find(item => item.str === '11')
    const lastValue = items.find(item => item.str === '242')
    assert.equal(firstValue.transform[5], lastValue.transform[5], 'all values for a record must share a row')
    assert.equal(items.filter(item => item.str === '1311').length, 1)
  } finally {
    await task.destroy()
  }
})

test('very wide detail chooses a larger landscape sheet with one complete column set', async () => {
  const headers = Array.from({ length: 34 }, (_, i) => 'Field-' + i)
  const rows = [headers.map((_, c) => 'Value-' + c + '!')]
  const blob = await module.exports.generateReportPdf({ title: 'Detailed records', subtitle: '', sections: [{ title: 'Records', headers, rows }] })
  const task = getDocument({ data: new Uint8Array(await blob.arrayBuffer()), useSystemFonts: false })
  const doc = await task.promise
  try {
    assert.equal(doc.numPages, 1)
    const page = await doc.getPage(1)
    assert.ok(page.view[2] > 1224, 'wide detail must use a larger sheet instead of tiny text or column bands')
    const { items } = await page.getTextContent()
    assert.doesNotMatch(items.map(item => item.str).join(' '), /Columns \d/)
    for (const value of rows[0]) assert.equal(items.filter(item => item.str === value).length, 1, value)
    const first = items.find(item => item.str === rows[0][0])
    const last = items.find(item => item.str === rows[0][33])
    assert.equal(first.transform[5], last.transform[5])
    for (const item of items.filter(item => item.str?.trim())) {
      const [x, y] = item.transform.slice(-2)
      assert.ok(x >= 39 && x + item.width <= page.view[2] - 39, item.str + ' exceeds margins')
      assert.ok(y >= 20 && y < page.view[3] - 20)
      assert.ok(item.height >= 8, 'table text must stay legible at actual PDF size')
    }
  } finally {
    await task.destroy()
  }
})


test('wide OVW-style grouped records keep complete IDs and dates on one text line', async () => {
  const headers = ['Group', 'Client Name', 'Program Start Date', 'Program End Date', 'Race/Ethnicity', 'Gender', 'Age Group', 'Client Special Classification', 'Disability', 'Relationship To Abuser', 'Victim Type', 'Exit Destination', 'OVW Service Status']
  const rows = ['CP-045366', 'CP-045377'].map((id, index) => [
    'DVSTOP\n# of Distinct Clients: 2\n' + id,
    index ? 'Kimberly Example' : 'Kathy Examplelongname', '11/18/2026', '11/30/2026',
    'Black or African American', 'Female', '76 to 84',
    '0-Victims with Disabilities: Cognitive/Physical/Mental', 'Disabled',
    'Current or Former Spouse or Intimate Partner', 'Domestic Violence',
    'Emergency shelter including hotel/motel voucher or Host Home Shelter', 'Fully Served',
  ])
  const blob = await module.exports.generateReportPdf({ title: 'OVW DQ', subtitle: '', sections: [{ title: 'Clients Served', headers, rows }] })
  const task = getDocument({ data: new Uint8Array(await blob.arrayBuffer()), useSystemFonts: false })
  const doc = await task.promise
  try {
    assert.equal(doc.numPages, 1)
    const page = await doc.getPage(1)
    assert.ok(page.view[2] >= 1008, 'OVW detail needs a wider sheet than Letter')
    const { items } = await page.getTextContent()
    for (const token of ['CP-045366', 'CP-045377', '11/18/2026', '11/30/2026']) {
      assert.ok(items.some(item => item.str === token), token + ' must not wrap its final digits')
    }
    const text = items.map(item => item.str).join(' ')
    assert.doesNotMatch(text, /Columns \d/)
    for (const item of items.filter(item => item.str?.trim())) {
      const [x, y] = item.transform.slice(-2)
      assert.ok(x >= 39 && x + item.width <= page.view[2] - 39, item.str + ' exceeds margins')
      assert.ok(y >= 20 && y < page.view[3] - 20)
    }
  } finally {
    await task.destroy()
  }
})
