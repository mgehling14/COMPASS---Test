import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import ts from 'typescript'
import * as React from 'react'
import * as jsx from 'react/jsx-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
function compile(name, dependencies = {}) {
  const module = { exports: {} }
  const source = readFileSync(new URL('./reporting/' + name, import.meta.url), 'utf8')
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText
  vm.runInNewContext(js, { module, exports: module.exports, Date, Intl, require: key => { assert.ok(key in dependencies, key); return dependencies[key] } })
  return module.exports
}
const dates = compile('reportDateDisplay.ts')
test('report date display pads dates and preserves date-only days without timezone conversion', () => {
  assert.equal(dates.reportDateDisplay('2026-01-02'), '01/02/2026')
  assert.equal(dates.reportDateDisplay('1/2/2026'), '01/02/2026')
  assert.equal(dates.reportDateDisplay('2026-11-01T00:00:00'), '11/01/2026 00:00:00')
  assert.equal(dates.reportDateDisplay('2026-12-31T23:30:00-07:00'), '12/31/2026 11:30 PM MST')
  assert.equal(dates.reportDateDisplay('Report dates: 2026-10-01 through 2026-12-31'), 'Report dates: 10/01/2026 through 12/31/2026')
  assert.equal(dates.reportDateDisplay('81234567-1234-4567-8910-000000000001'), '81234567-1234-4567-8910-000000000001')
  assert.equal(dates.reportDateDisplay('=HYPERLINK("x","y")'), '=HYPERLINK("x","y")')
  assert.equal(dates.reportDateDisplay(null), '')
})
test('generated instants and timestamps embedded in report copy use Phoenix time', () => {
  assert.equal(dates.reportTimestampDisplay('2026-12-04T14:42:30.772Z'), '12/04/2026 07:42 AM MST')
  assert.equal(dates.reportTimestampDisplay('2026-01-01T02:30:00Z'), '12/31/2025 07:30 PM MST')
  assert.equal(dates.reportTimestampDisplay('2026-07-01T12:00:00Z'), '07/01/2026 05:00 AM MST')
  assert.equal(dates.reportDateDisplay('Generated 2026-12-04T14:42:30.772Z. Dates: 2026-11-01 through 2026-11-30.'), 'Generated 12/04/2026 07:42 AM MST. Dates: 11/01/2026 through 11/30/2026.')
  assert.equal(dates.reportDateDisplay('Month: 2026-11'), 'Month: 11/2026')
  assert.equal(dates.reportTimestampDisplay('2026-01-01'), '01/01/2026')
  assert.equal(dates.reportTimestampDisplay('not a timestamp'), 'not a timestamp')
})

test('Glendale captions show a useful title and a consistently formatted real period', () => {
  const { glendaleTables } = compile('glendaleLayout.ts', {
    './reportDateDisplay': dates,
    './glendalePlan': { GLENDALE_SECTIONS: [{ name: 'Glendale_IndividualDemographics', columns: [] }] },
  })
  const row = { Month: '2026-11', Demographic: 'Race / Ethnicity', PeriodStart: '2026-11-01', PeriodEnd: '2026-11-30', Category: 'White', Count: 2 }
  const [table] = glendaleTables('Glendale_IndividualDemographics', [row])
  assert.equal(table.caption, 'Race / Ethnicity · 11/01/2026 – 11/30/2026')
  assert.equal(table.rows[0], row)
  assert.equal(row.PeriodStart, '2026-11-01')
})

test('quarterly report period and table dates use MM/DD/YYYY while input remains ISO', () => {
  const View = compile('QuarterlyReportView.tsx', {
    './reportCountingUnit': compile('reportCountingUnit.ts'),
    './reportColumnLabels': compile('reportColumnLabels.ts'),
    './ReportActionIcon': { __esModule: true, default: () => null },
    './ReportTableTools': { __esModule: true, default: () => null },
    './downloadReportRows': { reportFilename: (...parts) => parts.filter(Boolean).join(' - ') },
    react: React, 'react/jsx-runtime': jsx, './quarterlyEvidence': {}, './QuarterlyEvidenceTable': {}, './reportDateDisplay': dates,
    '../desDvReport': { reportCsv: () => '' }, './quarterlyReport': { quarterlySummaryRows: () => [] }, './QuarterlyReports.css': {},
  }).default
  const result = { generatedAt: '2026-12-02T20:00:00Z', displayIds: {}, warnings: [], datasets: {}, quarterly: {
    family: 'voca', period: { fiscalYear: 2027, quarter: 1, start: '2026-10-01', end: '2026-12-31', calendar: 'October–September fiscal year' }, program: 'All eligible programs', metrics: [], rules: [], downloads: [],
    sections: [{ id: 'clients', title: 'Client dates', tab: 'clients', columns: [{ key: 'Date', label: 'Date' }], rows: [{ Date: '2026-10-09' }] }],
  } }
  const html = renderToStaticMarkup(React.createElement(View, { result }))
  assert.match(html, /10\/01\/2026 – 12\/31\/2026/)
  assert.match(html, /10\/09\/2026/)
  assert.doesNotMatch(html, /2026-10-01|2026-10-09|2026-12-31/)
  assert.equal(result.quarterly.period.start, '2026-10-01')
  assert.equal(result.quarterly.sections[0].rows[0].Date, '2026-10-09')
})
