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
  vm.runInNewContext(js, { module, exports: module.exports, Date, Intl, Map, Set, WeakMap, structuredClone, console, require(name) {
    if (name === 'react') return React
    if (name === 'react/jsx-runtime') return jsx
    if (name === './ReportRowsDialog') return { __esModule: true, default: () => null }
    assert.ok(name.startsWith('./'), name)
    return load(name.slice(2) + (existsSync(new URL('./reporting/' + name.slice(2) + '.tsx', import.meta.url)) ? '.tsx' : '.ts'))
  } })
  return module.exports
}
const { legacyGroupSummaries, sharedReportColumnHeaders } = load('legacyGroupLayout.ts')
const { evaluateRdl, rdlEvidenceRows } = load('rdlExpressions.ts')
const { prepareNativeDesDvReport } = load('nativeDesDvPlan.ts')
const View = load('LegacyReportView.tsx').default
const guid = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`
const base = (n, program = 'DVSTOP') => ({ Program_Name: program, Client_ProfileID: guid(n), Client_RecordID: guid(n), client_name: 'Example ' + n, ServiceStartDate: '2026-11-01', ServiceEndDate: '2026-11-30', TANF_Eligibility: '1-Eligible', Turnaway_Status: '0-Not Turned Away' })
function fixture(id, dataset, records) {
  const report = prepareNativeDesDvReport(catalog.reports.find(report => report.id === id))
  return { report: { ...report, items: report.items.filter(item => item.kind === 'table' && item.dataset === dataset && (dataset !== 'DVSV_Services' || item.name === 'Tablix2')), datasets: report.datasets.filter(item => item.name === dataset) }, records, dataset }
}
function render(f, expandDetails = true, printAllPages = false) {
  const displayIds = {}, recordSources = {}
  for (const row of f.records) for (const [field, id] of Object.entries(row)) if (typeof id === 'string' && /^00000000-/.test(id)) {
    displayIds[id] = (field === 'T2_RecordID' ? 'PE-' : 'CP-') + id.slice(-3)
    recordSources[id] = field === 'T2_RecordID' ? 'ProgramEnrollment' : 'Client_Profile'
  }
  return renderToStaticMarkup(React.createElement(View, { report: f.report, expandDetails, printAllPages, parameters: {}, onOpenRecord: () => {},
    result: { generatedAt: '2026-12-04T14:00:00Z', displayIds, recordSources, warnings: [], datasets: { [f.dataset]: { rows: f.records } } },
  }))
}
const summaryRows = html => html.match(/<tr[^>]*class="ovw-service-summary-row"[^>]*>[\s\S]*?<\/tr>/g) || []
const recordLinks = html => (html.match(/class="impact-roster-record-link"/g) || []).length

const desCases = [
  { id: 'des-dv-bednight-dq-v26-0', dataset: 'DES_DV_02_bednights', rows: [{ ...base(1), Bednights: 7 }, { ...base(2), Bednights: 5 }, { ...base(3, 'Faith House'), Bednights: 4 }], labels: ['Bed Nights'], values: [12], evidence: [2], links: 3, privateCollapsed: true },
  { id: 'des-dv-client-dq-exhibit-e-v25-0', dataset: 'DES_DV_monthly_02_data', rows: [base(1), base(2), base(3, 'Faith House')], labels: ['Clients Served'], values: [2], evidence: [2], links: 3, privateCollapsed: true },
  { id: 'des-dv-client-exits-dq-exhibit-e-v25-0', dataset: 'DES_DV_monthly_02_data', rows: [{ ...base(1), T2_RecordID: guid(11), DischargeStatus: 'Positive', ExitDestination: 'Home' }, { ...base(1), T2_RecordID: guid(12), DischargeStatus: 'Unknown', ExitDestination: 'Other' }, { ...base(2, 'Faith House'), T2_RecordID: guid(13), DischargeStatus: 'Positive', ExitDestination: 'Home' }], labels: ['Distinct Clients Exited'], values: [1], evidence: [2], links: 6, privateCollapsed: false },
  { id: 'des-dv-client-dq-exhibit-e-v25-0', dataset: 'DES_DV_monthly_02_MCBAHours', program: 'CAAFA Outreach', summaries: 1, rows: [{ ...base(1, 'CAAFA Outreach'), MCBA_Hours_Served: 1.5 }, { ...base(2, 'CAAFA Outreach'), MCBA_Hours_Served: 2.25 }, { ...base(3, 'Faith House'), MCBA_Hours_Served: 4 }], labels: ['Clients Served', 'Outreach Service Hours'], values: [2, 3.75], evidence: [2, 2], links: 2, privateCollapsed: false },
]
for (const entry of desCases) test(`${entry.id} ${entry.dataset} preserves prepared grain, evidence and client/enrollment links`, () => {
  const f = fixture(entry.id, entry.dataset, entry.rows), table = f.report.items[0]
  const before = JSON.stringify(table), descriptors = legacyGroupSummaries(table)
  assert.equal(descriptors.length, 1)
  assert.deepEqual(Array.from(descriptors[0].metrics, metric => metric.label), entry.labels)
  const records = entry.rows.filter(row => row.Program_Name === (entry.program || 'DVSTOP')), context = { rows: records, row: records[0], parameters: {}, scopes: {} }
  descriptors[0].metrics.forEach((metric, index) => {
    assert.equal(evaluateRdl(metric.expression, context), entry.values[index])
    assert.equal(rdlEvidenceRows(metric.expression, context).length, entry.evidence[index])
  })
  const expanded = render(f)
  assert.equal(summaryRows(expanded).length, entry.summaries || 2)
  assert.equal(recordLinks(expanded), entry.links)
  assert.equal((expanded.match(/<thead/g) || []).length, 1)
  assert.doesNotMatch(expanded, />Group<|Report expression needs review/)
  for (const row of entry.rows.filter(row => !entry.program || row.Program_Name === entry.program)) assert.match(expanded, new RegExp('Example ' + row.Client_ProfileID.slice(-1)))
  const printed = render(f, true, true)
  assert.equal(recordLinks(printed), entry.links)
  assert.equal(summaryRows(printed).length, entry.summaries || 2)
  if (entry.privateCollapsed) assert.equal(recordLinks(render(f, false)), 0)
  else assert.equal(recordLinks(render(f, false)), entry.links, 'Preserve explicit native-adapter visibility')
  assert.equal(JSON.stringify(table), before)
})

test('DES unknown, hidden, toggled and nonprogram summaries fall back to their authored renderer', () => {
  for (const entry of desCases) {
    const f = fixture(entry.id, entry.dataset, entry.rows)
    for (const change of [
      summary => { summary.item.hidden = 'true' },
      summary => { summary.item.toggle = 'Unknown toggle' },
      summary => { summary.item.paragraphs[0][0].value += ' & "Unknown measure"' },
      summary => { summary.member.expressions = ['=Fields!Client_ProfileID.Value'] },
      summary => { const run = summary.item.paragraphs[0][0]; summary.item.paragraphs = [[{ ...run, value: run.value.slice(0, 10) }, { ...run, value: run.value.slice(10) }]] },
    ]) {
      const table = structuredClone(f.report.items[0]); change(legacyGroupSummaries(table)[0])
      assert.equal(legacyGroupSummaries(table).length, 0)
    }
  }
})

test('ACJC category and nested service totals appear once in their original scopes without losing records', () => {
  const rows = [
    { ...base(1), ServiceCategory: 'Safety', Service: 'Crisis', svcs_RecordID: 'SV-A', Hrs: 1 },
    { ...base(1), ServiceCategory: 'Safety', Service: 'Crisis', svcs_RecordID: 'SV-B', Hrs: 2 },
    { ...base(2), ServiceCategory: 'Safety', Service: 'Planning', svcs_RecordID: 'SV-C', Hrs: 1 },
    { ...base(3), ServiceCategory: 'Basic Needs', Service: 'Transport', svcs_RecordID: 'SV-D', Hrs: 1 },
    { ...base(4), ServiceCategory: 'Basic Needs', Service: 'Transport', svcs_RecordID: 'SV-E', Hrs: 1 },
  ]
  const f = fixture('acjc-caafa-shelter-annual-report-v25-0', 'DVSV_Services', rows)
  const expanded = render(f), summaries = summaryRows(expanded)
  assert.equal(summaries.length, 5, 'Two category scopes and three nested service scopes')
  assert.equal(recordLinks(expanded), 5)
  assert.doesNotMatch(expanded, /Toggle by Service|Count of Services|>Group<|Report expression needs review/)
  assert.equal((expanded.match(/<thead/g) || []).length, 1)
  assert.ok(summaries.some(row => /Safety/.test(row) && /View contributing rows for Service Records, 3/.test(row)))
  assert.ok(summaries.some(row => /Crisis/.test(row) && /View contributing rows for Service Records, 2/.test(row)))
  const collapsed = render(f, false)
  assert.equal(summaryRows(collapsed).length, 2)
  assert.equal(recordLinks(collapsed), 0)
  assert.doesNotMatch(collapsed, /View contributing rows for Service Records, 1/)
  const printed = render(f, true, true)
  assert.equal(recordLinks(printed), 5)
  assert.equal((printed.match(/Total Services:/g) || []).length, 2)
  assert.equal((printed.match(/Total Count:/g) || []).length, 3)
  const table = f.report.items[0], descriptors = legacyGroupSummaries(table)
  descriptors[1].item.toggle = undefined
  assert.equal(summaryRows(render(f)).filter(row => /View contributing rows for Service Records/.test(row)).length, 2, 'Permanent hidden subgroup total stays hidden')
})

test('Shelter Exceptions keeps its real aggregate body rows and every record while category labels appear once', () => {
  const rows = [{ ...base(1), Exception: 'Missing checkout', Note: 'A' }, { ...base(2), Exception: 'Missing checkout', Note: 'B' }, { ...base(3), Exception: 'Overlap', Note: 'C' }]
  const f = fixture('dv-shelter-exceptions-v24-0', 'dvshelter_exceptions', rows), table = f.report.items[0]
  const originalCount = table.rows[1][0].items[0].paragraphs[0][0].value
  const expanded = render(f), summaries = summaryRows(expanded)
  assert.equal(summaries.length, 2)
  assert.equal(recordLinks(expanded), 3)
  assert.equal((expanded.match(/<thead/g) || []).length, 1)
  assert.doesNotMatch(expanded, />Group<|Report expression needs review/)
  const context = { rows: rows.slice(0, 2), row: rows[0], parameters: {}, scopes: {} }
  assert.match(expanded, new RegExp(evaluateRdl(originalCount, context)))
  assert.equal((expanded.match(/title="View contributing rows"/g) || []).length, 2, 'Both authored Count body rows remain')
  assert.equal(recordLinks(render(f, true, true)), 3)
  assert.equal(recordLinks(render(f, false)), 0)
  assert.equal(table.rows[1][0].items[0].paragraphs[0][0].value, originalCount)
})

test('annual and monthly matrices stay unchanged, and unknown category layouts use the ordinary renderer', () => {
  for (const id of ['annual-agency-demographics-dv-and-sv-v26-0', 'des-dv-monthly-report-exhibit-e-v26-0', 'dv-and-sv-quarterly-performance-snapshot-v26-2', 'ovw-monthly-report-exhibit-j-v26-1']) {
    const report = catalog.reports.find(report => report.id === id), before = JSON.stringify(report)
    for (const table of report.items.filter(item => item.kind === 'table')) assert.equal(legacyGroupSummaries(table).length, 0)
    assert.equal(JSON.stringify(report), before)
  }
  const acjc = structuredClone(catalog.reports.find(report => report.id === 'acjc-caafa-shelter-annual-report-v25-0').items.find(item => item.name === 'Tablix2'))
  legacyGroupSummaries(acjc)[0].item.paragraphs[0][0].value += ' & "Additional total"'
  assert.equal(legacyGroupSummaries(acjc).length, 0)
})


test('shared matrix ancestors become one caption while leaf headings and every value remain', () => {
  const full = prepareNativeDesDvReport(catalog.reports.find(report => report.id === 'des-dv-monthly-report-exhibit-e-v26-0'))
  const table = full.items.find(item => item.kind === 'table')
  const rows = [base(1), base(2, 'Faith House')]
  const { reportTableAxes } = load('rdlLayout.ts')
  const axes = reportTableAxes(table, rows, { rows, parameters: {}, scopes: { [table.dataset]: rows }, globals: {} })
  const shared = sharedReportColumnHeaders(axes.columns)
  assert.equal(shared.length, 2)
  const report = { ...full, items: [table] }
  const html = renderToStaticMarkup(React.createElement(View, { report, parameters: {}, result: { generatedAt: '2026-12-04', warnings: [], displayIds: {}, datasets: { [table.dataset]: { rows } } } }))
  const caption = html.match(/<caption class="report-table-caption"[^>]*>([\s\S]*?)<\/caption>/)?.[1] || ''
  assert.match(caption, /Shelter &amp; TH/)
  assert.match(caption, /Section A\/H - People Served/)
  const head = html.match(/<thead>([\s\S]*?)<\/thead>/)?.[1] || ''
  assert.doesNotMatch(head, /Shelter &amp; TH|Section A\/H/)
  for (const leaf of ['TANF Eligibility', 'DVSTOP', 'Faith House', 'Total']) assert.ok(head.includes(leaf), leaf)
  assert.equal((head.match(/<th /g) || []).length, axes.columns.length)
  assert.ok(caption.replace(/<[^>]*>/g, '').includes('\n'), 'PDF caption parts keep literal word boundaries')
})

test('different matrix contexts, single leaves and unrelated headings are never collapsed', () => {
  const context = { rows: [], parameters: {}, scopes: {} }, member = { header: [] }
  const shared = { member, context }, leafA = { member: { header: [] }, context }, leafB = { member: { header: [] }, context }
  assert.equal(sharedReportColumnHeaders([{ headers: [shared, leafA] }, { headers: [shared, leafB] }]).length, 1)
  assert.equal(sharedReportColumnHeaders([{ headers: [shared] }, { headers: [shared] }]).length, 0, 'Keep each leaf heading')
  assert.equal(sharedReportColumnHeaders([{ headers: [shared, leafA] }]).length, 0)
  assert.equal(sharedReportColumnHeaders([{ headers: [shared, leafA] }, { headers: [{ member, context: { ...context } }, leafB] }]).length, 0)
  assert.equal(sharedReportColumnHeaders([{ headers: [shared, leafA] }, { headers: [leafB] }]).length, 0)
  const nested = { member: { header: [{ kind: 'table' }] }, context }
  assert.equal(sharedReportColumnHeaders([{ headers: [nested, leafA] }, { headers: [nested, leafB] }]).length, 0, 'Do not move an embedded table into a caption')
})
