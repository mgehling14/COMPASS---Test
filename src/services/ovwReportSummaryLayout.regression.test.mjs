import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import ts from 'typescript'
import * as React from 'react'
import * as jsx from 'react/jsx-runtime'
import { renderToStaticMarkup } from 'react-dom/server'

const catalog = JSON.parse(readFileSync(new URL('./reporting/legacyReportCatalog.json', import.meta.url), 'utf8'))
const cache = new Map()
function load(file) {
  if (cache.has(file)) return cache.get(file)
  const source = new URL('./reporting/' + file, import.meta.url)
  const module = { exports: {} }
  cache.set(file, module.exports)
  const js = ts.transpileModule(readFileSync(source, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText
  vm.runInNewContext(js, { module, exports: module.exports, Date, Intl, Map, Set, WeakMap, console, require(name) {
    if (name === 'react') return React
    if (name === 'react/jsx-runtime') return jsx
    if (name === './ReportRowsDialog') return { __esModule: true, default: () => null }
    assert.ok(name.startsWith('./'), name)
    return load(name.slice(2) + (existsSync(new URL('./reporting/' + name.slice(2) + '.tsx', import.meta.url)) ? '.tsx' : '.ts'))
  } })
  return module.exports
}
const { ovwServiceSummary } = load('ovwReportLayout.ts')
const { evaluateRdl, rdlEvidenceRows } = load('rdlExpressions.ts')
const View = load('LegacyReportView.tsx').default
const source = catalog.reports.find(report => report.id === 'ovw-dq-report-v26-1')
const table = source.items.find(item => item.kind === 'table' && item.dataset === 'OVW_03_svcs')
const report = { ...source, items: [table], datasets: source.datasets.filter(dataset => dataset.name === 'OVW_03_svcs') }
const rows = [
  { Program_Name: 'DVSTOP', Client_ProfileID: 'CP-TEST1', client_name: 'Example One', OVW_Services: 'D-Crisis intervention', svcs_RecordID: 'SV-TEST1', DateOfService: '2026-11-01', ServiceCategory: 'Safety', Service: 'Crisis', Hrs: 1 },
  { Program_Name: 'DVSTOP', Client_ProfileID: 'CP-TEST2', client_name: 'Example Two', OVW_Services: 'D-Crisis intervention', svcs_RecordID: 'SV-TEST2', DateOfService: '2026-11-02', ServiceCategory: 'Safety', Service: 'Crisis', Hrs: 2 },
  { Program_Name: 'Other program', Client_ProfileID: 'CP-TEST3', client_name: 'Example Three', OVW_Services: 'J-Transportation', svcs_RecordID: 'SV-TEST3', DateOfService: '2026-11-03', ServiceCategory: 'Basic Needs', Service: 'Transportation', Hrs: 1 },
]
const render = (expandDetails, printAllPages = false) => renderToStaticMarkup(React.createElement(View, {
  report, parameters: {}, expandDetails, printAllPages,
  result: { generatedAt: '2026-12-04T14:00:00Z', displayIds: {}, warnings: [], datasets: { OVW_03_svcs: { rows } } },
}))

test('OVW service summary retains each original aggregate and exact category evidence', () => {
  const summary = ovwServiceSummary(table)
  assert.equal(summary.metrics.length, 14)
  const context = { rows: rows.slice(0, 2), row: rows[0], parameters: {}, scopes: {} }
  const original = evaluateRdl(summary.item.paragraphs[0][0].value, context)
  for (const metric of summary.metrics) {
    const value = evaluateRdl(metric.expression, context)
    assert.ok(original.includes(`# of ${metric.label}: ${value}`))
    const evidence = rdlEvidenceRows(metric.expression, context)
    assert.equal(evidence.length, value)
    assert.ok(evidence.every(row => row.OVW_Services === 'D-Crisis intervention'))
  }
})

test('screen summary is one compact label/count grid per program, with no duplicate full-expression link or toggle label', () => {
  const html = render(true)
  assert.equal((html.match(/class="ovw-service-summary-row"/g) || []).length, 2)
  assert.equal((html.match(/class="ovw-service-summary"/g) || []).length, 2)
  assert.equal((html.match(/Service counts can include the same client more than once/g) || []).length, 2)
  assert.match(html, /aria-label="View contributing rows for Crisis interventions, 2"[^>]*>2<\/button>/)
  assert.doesNotMatch(html, /OVW Service Toggle|The service counts below are not distinct|# of /)
  const extractedText = html.replace(/<[^>]*>/g, '')
  assert.match(extractedText, /DVSTOP\s+Service counts can include the same client more than once\.\s+Civil legal advocacy/)
  for (const row of rows) {
    assert.equal((html.match(new RegExp(row.svcs_RecordID, 'g')) || []).length, 1)
    assert.equal((html.match(new RegExp(row.Client_ProfileID, 'g')) || []).length, 1)
  }
})

test('collapsed detail privacy and all-page PDF labels/records remain intact', () => {
  const collapsed = render(false)
  assert.equal((collapsed.match(/class="ovw-service-summary-row"/g) || []).length, 2)
  for (const row of rows) assert.doesNotMatch(collapsed, new RegExp(row.svcs_RecordID))
  const printed = render(true, true)
  assert.equal((printed.match(/The service counts below are not distinct/g) || []).length, 2)
  for (const row of rows) assert.equal((printed.match(new RegExp(row.svcs_RecordID, 'g')) || []).length, 1)
})

test('unrecognized OVW summary expressions fall back unchanged, without mutating source report', () => {
  const original = JSON.stringify(source)
  const copy = structuredClone(table)
  const summary = ovwServiceSummary(copy)
  summary.item.paragraphs[0][0].value += ' & "Additional measure"'
  assert.equal(ovwServiceSummary(copy), undefined)
  const hidden = structuredClone(table)
  ovwServiceSummary(hidden).item.hidden = 'true'
  assert.equal(ovwServiceSummary(hidden), undefined, 'Never promote a hidden summary into visible UI')
  assert.equal(ovwServiceSummary({ ...table, dataset: 'Other' }), undefined)
  assert.equal(JSON.stringify(source), original)
})
