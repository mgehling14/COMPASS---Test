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
const { ovwDqSummary } = load('ovwReportLayout.ts')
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
  const summary = ovwDqSummary(table)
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
  const summary = ovwDqSummary(copy)
  summary.item.paragraphs[0][0].value += ' & "Additional measure"'
  assert.equal(ovwDqSummary(copy), undefined)
  const hidden = structuredClone(table)
  ovwDqSummary(hidden).item.hidden = 'true'
  assert.equal(ovwDqSummary(hidden), undefined, 'Never promote a hidden summary into visible UI')
  assert.equal(ovwDqSummary({ ...table, dataset: 'Other' }), undefined)
  assert.equal(JSON.stringify(source), original)
})


const fixtureId = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`
const section = dataset => source.items.find(item => item.kind === 'table' && item.dataset === dataset)
function renderSection(dataset, records, expandDetails = true, printAllPages = false) {
  const report = { ...source, items: [section(dataset)], datasets: source.datasets.filter(item => item.name === dataset) }
  const displayIds = Object.fromEntries(records.map(row => [row.Client_ProfileID, 'CP-' + row.Client_ProfileID.slice(-3)]))
  return renderToStaticMarkup(React.createElement(View, { report, expandDetails, printAllPages, parameters: {}, onOpenRecord: () => {},
    result: { generatedAt: '2026-12-04T14:00:00Z', displayIds, warnings: [], datasets: { [dataset]: { rows: records } } },
  }))
}
const base = (n, program = 'DVSTOP') => ({ Program_Name: program, Client_ProfileID: fixtureId(n), client_name: 'Record ' + n, ServiceStartDate: '2026-11-01', ServiceEndDate: '2026-11-30' })
const sectionCases = [
  { dataset: 'OVW_02_demographics', metric: 'Distinct Clients', records: [base(1), base(1), base(2), base(1, 'Other program')], value: 2, detailCount: 3, sourceLabel: '# of Distinct Clients: ' },
  { dataset: 'OVW_04_bednights', metric: 'Bed Nights', records: [{ ...base(1), pe_RecordID: fixtureId(11), Bednights: 7 }, { ...base(1), pe_RecordID: fixtureId(12), Bednights: 5 }, { ...base(2, 'Other program'), pe_RecordID: fixtureId(13), Bednights: 3 }], value: 12, detailCount: 3, sourceLabel: 'Total Bednights: ' },
  { dataset: 'OVW_05_calls', metric: 'Calls', records: [{ ...base(1), UniqueCall_ID: fixtureId(21), Call_Date: '2026-11-01', Call_Type: 'Unknown current value' }, { ...base(1), UniqueCall_ID: fixtureId(22), Call_Date: '2026-11-02', Call_Type: 'Another unknown value' }, { ...base(2, 'Other program'), UniqueCall_ID: fixtureId(23), Call_Date: '2026-11-03' }], value: 2, detailCount: 3, sourceLabel: '# of Calls: ' },
]

for (const fixture of sectionCases) {
  test(`${fixture.metric} keeps its original program aggregate, evidence grain and record links`, () => {
    const summary = ovwDqSummary(section(fixture.dataset))
    assert.equal(summary.metrics.length, 1)
    const records = fixture.records.filter(row => row.Program_Name === 'DVSTOP')
    const context = { rows: records, row: records[0], parameters: {}, scopes: {} }
    assert.equal(evaluateRdl(summary.metrics[0].expression, context), fixture.value)
    assert.equal(evaluateRdl(summary.item.paragraphs[0][0].value, context), fixture.sourceLabel + fixture.value)
    assert.deepEqual(Array.from(rdlEvidenceRows(summary.metrics[0].expression, context)), records)
    const expanded = renderSection(fixture.dataset, fixture.records)
    assert.equal((expanded.match(/class="ovw-service-summary-row"/g) || []).length, 2, 'One summary per program')
    assert.equal((expanded.match(/class="impact-roster-record-link"/g) || []).length, fixture.detailCount, 'Keep each actual client record link')
    assert.doesNotMatch(expanded, /Client ID Toggle|OVW Service Toggle|>Group<|Report expression needs review/)
    assert.equal((expanded.match(/<thead/g) || []).length, 1)
    assert.equal((expanded.match(/<tr/g) || []).length, 1 + 2 + fixture.detailCount, 'One heading row, program summaries and actual records only')
    assert.match(expanded, new RegExp(`aria-label="View contributing rows for ${fixture.metric}, ${fixture.value}"[^>]*>${fixture.value}<`))
    const collapsed = renderSection(fixture.dataset, fixture.records, false)
    assert.doesNotMatch(collapsed, /CP-00[12]|class="impact-roster-record-link"/)
    const printed = renderSection(fixture.dataset, fixture.records, true, true)
    assert.equal((printed.match(new RegExp(fixture.sourceLabel, 'g')) || []).length, 2)
    assert.equal((printed.match(/class="impact-roster-record-link"/g) || []).length, fixture.detailCount)
  })
}

test('all OVW summary recognizers refuse hidden, toggled, changed and newly subgrouped totals', () => {
  for (const fixture of sectionCases) {
    for (const modify of [
      summary => { summary.item.hidden = 'true' },
      summary => { summary.item.toggle = 'Program' },
      summary => { summary.item.paragraphs[0][0].value += ' & "Additional count"' },
      summary => { summary.member.expressions = ['=Fields!Call_Type.Value'] },
    ]) {
      const copy = structuredClone(section(fixture.dataset))
      modify(ovwDqSummary(copy))
      assert.equal(ovwDqSummary(copy), undefined)
    }
    const headerless = structuredClone(section(fixture.dataset))
    headerless.rowMembers[0].members[0] = { name: 'CallType', expressions: ['=Fields!Call_Type.Value'], filters: [], sorts: [], hidden: '', header: [], members: [headerless.rowMembers[0].members[0]] }
    assert.equal(ovwDqSummary(headerless), undefined, 'Do not promote a new headerless subgroup as a program total')
  }
})
