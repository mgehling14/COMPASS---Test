import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import ts from 'typescript'

function compile(name, dependencies = {}) {
  const module = { exports: {} }
  const source = readFileSync(new URL('./reporting/' + name, import.meta.url), 'utf8')
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  vm.runInNewContext(js, { module, exports: module.exports, Date, Intl, require: key => {
    assert.ok(key in dependencies, key)
    return dependencies[key]
  } })
  return module.exports
}
const dates = compile('reportDateDisplay.ts')
const { buildReportPrintContent } = compile('reportPrintContent.ts', {
  react: {}, 'react-dom': {}, 'react-dom/client': {},
  './LegacyReportView': {}, './reportColumnLabels': compile('reportColumnLabels.ts'), './reportDateDisplay': dates,
})
const cell = textContent => ({ textContent, childElementCount: 0, children: [], colSpan: 1, rowSpan: 1 })
function outputFixture() {
  const heading = { tagName: 'H3', textContent: 'Agency demographics', matches: () => false }
  const generated = { tagName: 'P', textContent: 'Generated 2026-01-01T02:30:00Z. Current program labels are shown; source calculations use compatibility labels to preserve legacy grouping.', matches: selector => selector.includes('.report-generated') }
  const header = { cells: ['Gender', 'Total'].map(cell) }
  const row = { cells: ['Female', '24'].map(cell), hasAttribute: () => false }
  const table = {
    tagName: 'TABLE', rows: [header, row], tHead: { rows: [header] },
    caption: { textContent: 'Agency demographics', classList: { contains: () => true } },
    getAttribute: () => null, matches: () => false,
  }
  return { children: [heading, generated, table], matches: selector => selector === '.legacy-report-output', querySelector: selector => selector.includes('h3') ? heading : null, hasAttribute: () => false }
}

test('PDF metadata uses Phoenix time and demographic headings without duplicated technical copy', () => {
  const report = { title: 'Agency demographics', parameters: [{ name: 'FiscalYear', prompt: 'Fiscal Year', hidden: false, values: [] }] }
  const result = { generatedAt: '2026-01-01T02:30:00Z', warnings: [], datasets: {}, displayIds: {} }
  const output = outputFixture()
  const second = { ...output.children[2], rows: [{ cells: ['Race', 'Total'].map(cell) }, { cells: ['White', '24'].map(cell), hasAttribute: () => false }], tHead: { rows: [{ cells: ['Race', 'Total'].map(cell) }] } }
  output.children.push(second)
  const content = buildReportPrintContent(report, result, { FiscalYear: 2026 }, output)
  assert.equal(content.subtitle, 'Fiscal Year: 2026 · Generated 12/31/2025 07:30 PM MST')
  assert.equal(content.sections[0].title, 'Gender')
  assert.equal(content.sections[1].title, 'Race')
  assert.equal(JSON.stringify(content.sections[0].headers), JSON.stringify(['Gender', 'Total']))
  assert.equal(JSON.stringify(content.sections[0].rows), JSON.stringify([['Female', '24']]))
  assert.doesNotMatch(JSON.stringify(content), /Current program labels|compatibility labels|Report details|2026-01-01/)
  assert.equal(result.generatedAt, '2026-01-01T02:30:00Z')
})

test('quarterly PDF period days stay unchanged and generated time uses Phoenix year rollover', () => {
  const report = { title: 'Quarterly report', parameters: [] }
  const result = {
    generatedAt: '2026-01-01T02:30:00Z', warnings: [], datasets: {}, displayIds: {},
    quarterly: { metrics: [], rules: [], period: { start: '2025-10-01', end: '2025-12-31', calendar: 'October–September fiscal year' }, program: 'All programs', sections: [
      { title: 'Service dates', description: 'Dates for 2025-12-01 through 2025-12-31.', columns: [{ key: 'date', label: 'Service date' }], rows: [{ date: '2025-12-31' }] },
    ] },
  }
  const content = buildReportPrintContent(report, result, {}, outputFixture())
  assert.match(content.subtitle, /10\/01\/2025 – 12\/31\/2025.*Generated 12\/31\/2025 07:30 PM MST/)
  assert.equal(content.sections[1].rows[0][0], '12/31/2025')
  assert.equal(content.sections[1].paragraphs[0], 'Dates for 12/01/2025 through 12/31/2025.')
  assert.equal(result.quarterly.sections[0].rows[0].date, '2025-12-31')
})

test('SASP demographic PDF retains the footer total after every body category', () => {
  const output = outputFixture()
  const table = output.children[2]
  const categories = [['Male', '4'], ['Female', '18'], ['Other', '2'], ['Unknown/Not Reported', '0']]
  const body = categories.map(values => ({ cells: values.map(cell), hasAttribute: () => false }))
  const footer = { cells: ['Total', '24'].map(cell), hasAttribute: () => false }
  table.tBodies = [{ rows: body }]
  table.tFoot = { rows: [footer] }
  // HTMLTableElement.rows includes head, body and footer rows in this order.
  table.rows = [...table.tHead.rows, ...body, ...table.tFoot.rows]
  const content = buildReportPrintContent({ title: 'SASP MUSKIE Report', parameters: [] }, {
    generatedAt: '2026-12-04T16:00:00Z', warnings: [], datasets: {}, displayIds: {},
  }, {}, output)
  assert.deepEqual(JSON.parse(JSON.stringify(content.sections[0].rows)), [...categories, ['Total', '24']])
  assert.equal(content.sections[0].rows.filter(row => row[0] === 'Total').length, 1)
})


test('a shared matrix caption supplies PDF context without polluting the first column header', () => {
  const output = outputFixture(), table = output.children[2]
  const labels = ['TANF Eligibility', 'DVSTOP', 'Faith House', 'Total']
  const head = { cells: labels.map(cell) }
  table.caption = { textContent: 'Shelter & TH\nSection A/H - People Served', classList: { contains: () => false } }
  table.tHead = { rows: [head] }
  table.rows = [head, { cells: ['TANF Adult', '3', '2', '5'].map(cell), hasAttribute: () => false }]
  const content = buildReportPrintContent({ title: 'DES DV Monthly', parameters: [] }, { generatedAt: '2026-12-04', warnings: [], datasets: {}, displayIds: {} }, {}, output)
  assert.equal(content.sections[0].title, 'Shelter & TH Section A/H - People Served')
  assert.deepEqual(Array.from(content.sections[0].headers), labels)
  assert.deepEqual(Array.from(content.sections[0].rows[0]), ['TANF Adult', '3', '2', '5'])
})


test('sequential shared matrix captions each become their own PDF section title', () => {
  const output = outputFixture()
  const titles = ['Shelter & TH — People Served', 'Shelter & TH — Occupancy', 'Shelter & TH — Exits']
  const labels = ['Measure', 'DVSTOP', 'Faith House', 'Total']
  const tables = titles.map((title, index) => {
    const head = { cells: labels.map(cell) }
    return { ...output.children[2], caption: { textContent: title, classList: { contains: () => false }, hasAttribute: name => name === 'data-report-shared-heading' },
      tHead: { rows: [head] }, rows: [head, { cells: ['Value', String(index + 1), '2', String(index + 3)].map(cell), hasAttribute: () => false }] }
  })
  output.children.splice(2, 1, ...tables)
  const content = buildReportPrintContent({ title: 'DES DV Monthly', parameters: [] }, { generatedAt: '2026-12-04', warnings: [], datasets: {}, displayIds: {} }, {}, output)
  assert.deepEqual(Array.from(content.sections, section => section.title), titles)
  content.sections.forEach((section, index) => {
    assert.deepEqual(Array.from(section.headers), labels)
    assert.deepEqual(Array.from(section.rows[0]), ['Value', String(index + 1), '2', String(index + 3)])
    assert.equal(section.paragraphs?.length || 0, 0, 'Do not repeat the caption as description text')
  })
})
