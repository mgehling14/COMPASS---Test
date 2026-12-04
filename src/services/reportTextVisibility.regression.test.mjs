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
const View = load('LegacyReportView.tsx').default
const render = (report, rows, expandDetails) => renderToStaticMarkup(React.createElement(View, {
  report, parameters: {}, expandDetails, printAllPages: true,
  result: { generatedAt: '2026-12-04T14:00:00Z', displayIds: {}, warnings: [], datasets: Object.fromEntries(report.datasets.map(dataset => [dataset.name, { rows }])) },
}))

function textItems(items) {
  return items.flatMap(item => item.kind === 'text' ? [item] : [
    ...item.rowMembers.flatMap(function member(node) { return [...textItems(node.header), ...node.members.flatMap(member)] }),
    ...item.columnMembers.flatMap(function member(node) { return [...textItems(node.header), ...node.members.flatMap(member)] }),
    ...item.rows.flatMap(row => row.flatMap(cell => textItems(cell.items))),
  ])
}

test('expanded Bednight DQ renders every supplied detail ID, name, dates and bednights', () => {
  const report = catalog.reports.find(report => report.id === 'des-dv-bednight-dq-v26-0')
  const rows = Array.from({ length: 3 }, (_, index) => ({ Program_Name: 'Faith House', Client_ProfileID: 'CP-TEST' + index, client_name: 'Bednight Person ' + index, ServiceStartDate: '2026-11-01', ServiceEndDate: '2026-11-30', Bednights: index + 1 }))
  const collapsed = render(report, rows, false)
  const expanded = render(report, rows, true)
  for (const row of rows) {
    assert.doesNotMatch(collapsed, new RegExp(row.client_name))
    assert.match(expanded, new RegExp(row.client_name))
    assert.match(expanded, new RegExp(row.Client_ProfileID))
  }
  assert.equal((expanded.match(/CP-TEST\d/g) || []).length, rows.length)
  assert.match(expanded, /11\/01\/2026/)
  assert.match(expanded, /11\/30\/2026/)
  assert.match(collapsed, /Total Bednights: 6/)
  assert.match(expanded, /Total Bednights: 6/)
  assert.ok(textItems(report.items).some(item => item.name === 'Bednights3' && item.toggle === 'Program_Name2'))
})

test('expanded shelter Client DQ restores authored toggle fields while permanent hidden text remains hidden', () => {
  const source = catalog.reports.find(report => report.id === 'des-dv-client-dq-exhibit-e-v25-0')
  const report = { ...source, items: [...source.items, { kind: 'text', name: 'InternalOnly', hidden: 'true', top: '', style: {}, paragraphs: [[{ value: 'PERMANENT-HIDDEN-MARKER', style: {} }]] }] }
  const rows = [{ Program_Name: 'DVSTOP', Client_ProfileID: 'CP-SHELTER', Client_RecordID: 'CP-SHELTER', client_name: 'Shelter Person', ServiceStartDate: '2026-11-03', ServiceEndDate: '2026-11-20', TANF_Eligibility: '1-Yes', Turnaway_Status: 'Shelter provided', MCBA_Hours_Served: 2 }]
  const collapsed = render(report, rows, false)
  const expanded = render(report, rows, true)
  assert.doesNotMatch(collapsed, /Shelter Person/)
  assert.match(expanded, /Shelter Person/)
  assert.match(expanded, /CP-SHELTER/)
  assert.match(expanded, /11\/03\/2026/)
  assert.match(expanded, /11\/20\/2026/)
  assert.match(expanded, /Not Turned Away/)
  assert.doesNotMatch(expanded, /PERMANENT-HIDDEN-MARKER/)
  const detail = textItems(report.items).find(item => item.name === 'client_name2')
  assert.equal(detail.toggle, 'Program_Name3')
})
