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

test('wide tables repeat row identifiers and preserve every column and oversized cell', async () => {
  const headers = Array.from({ length: 13 }, (_, i) => 'Column-' + i)
  const rows = Array.from({ length: 4 }, (_, r) => headers.map((_, c) => 'R' + r + 'C' + c + '!'))
  rows[1][4] = Array.from({ length: 120 }, (_, i) => 'Detail-' + i + '!').join('\n')
  const blob = await module.exports.generateReportPdf({ title: 'Wide report', subtitle: '', sections: [{ title: 'Records', headers, rows }] })
  const task = getDocument({ data: new Uint8Array(await blob.arrayBuffer()), useSystemFonts: false })
  const doc = await task.promise
  try {
    assert.ok(doc.numPages >= 4)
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
      for (const line of value.split('\n')) assert.equal(words.filter(word => word === line).length, row[0] === value ? 2 : 1, line)
    }
  } finally {
    await task.destroy()
  }
})

test('compact column bands share one page when the second band fits in full', async () => {
  const headers = Array.from({ length: 9 }, (_, i) => 'Heading ' + i)
  const rows = Array.from({ length: 3 }, (_, i) => headers.map((_, c) => 'Cell-' + i + '-' + c))
  const blob = await module.exports.generateReportPdf({ title: 'Program totals', subtitle: '', sections: [{ title: 'Activity', headers, rows }] })
  const task = getDocument({ data: new Uint8Array(await blob.arrayBuffer()), useSystemFonts: false })
  const doc = await task.promise
  try {
    assert.equal(doc.numPages, 1)
    const { items } = await (await doc.getPage(1)).getTextContent()
    assert.match(items.map(item => item.str).join(' '), /Cell-2-6.*Columns 8–9 of 9.*Cell-2-8/)
  } finally {
    await task.destroy()
  }
})
