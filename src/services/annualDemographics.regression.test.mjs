import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import ts from 'typescript'

const catalog = JSON.parse(readFileSync(new URL('./reporting/legacyReportCatalog.json', import.meta.url)))
const plans = JSON.parse(readFileSync(new URL('./reporting/nativeReportQueries.json', import.meta.url))).queries
const report = catalog.reports.find(r => r.id.startsWith('annual-agency-demographics'))
function load(path) {
  const module = { exports: {} }
  const source = readFileSync(path, 'utf8')
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText,
    { module, exports: module.exports, require: id => load(new URL(id + '.ts', path)), Date, setTimeout, performance, Intl, AbortSignal })
  return module.exports
}
const { annualDemographicScope, redundantAnnualServiceYears } = load(new URL('./reporting/annualDemographics.ts', import.meta.url))
const { NativeReportEvaluator } = load(new URL('./reporting/nativeReportEvaluator.ts', import.meta.url))
const asOf = '2026-12-01'
const enrollments = [
  { RecordID: 'a', Program: 'DVSTOP', ServiceStartDate: '2025-06-30', ServiceEndDate: '2025-07-01' },
  { RecordID: 'b', Program: 'REACH Center' },
  { RecordID: 'd', Program: 'Faith House', ServiceStartDate: '2026-06-01', ServiceEndDate: null },
  { RecordID: 'unlinked', Program: 'DVSTOP', ServiceStartDate: '1970-01-01', ServiceEndDate: '1970-04-01' },
]
const services = [
  ['s1', 'b', '2023-06-30'], ['s2', 'b', '2025-06-30'], ['s3', 'b', '2025-07-01'], ['s4', 'b', '2025-07-15'],
  ['missing', 'unlinked', '2021-02-01'], ['wrong-label', 'b', '2022-01-01'],
]
const tables = {
  Client_Profile: [{ document_id: 'c', first_name: 'Sample', last_name: 'Test', dob: '2000-01-01' }],
  documents: ['a', 'b', 'd'].map(RecordId => ({ RecordId, ParentId: 'c' })),
  ProgramEnrollment: enrollments,
  Links: services.map(([LinkFromId, LinkToId]) => ({ LinkFromId, LinkToId })),
  Services: services.map(([RecordID, , DateofService]) => ({ RecordID, DateofService, ProgramEnrollment: RecordID === 'wrong-label' ? 'Other' : 'REACH Center | example' })),
}
const ordered = rows => Array.from(rows, row => JSON.stringify(row)).sort()
test('annual eligible years and demographic rows match the full compiled view across July rollover, service-only history and gaps', async () => {
  const calendar = []
  for (let year = 2021; year <= 2027; year++) calendar.push(...annualDemographicScope(tables, year, asOf).tables.Ref_Dates)
  for (const year of [2023, 2024, 2025, 2026, 2027]) {
    const run = (data, name) => new NativeReportEvaluator(catalog, plans, data, { fiscal_year: year }, asOf, new AbortController().signal).query(plans[report.id + ':' + name])
    const full = { ...tables, Ref_Dates: calendar }
    const scope = annualDemographicScope(tables, year, asOf)
    const years = (await run(full, 'filter_fiscal_year')).rows.map(row => row.fiscal_year)
    assert.deepEqual([...scope.years], [...years])
    assert.deepEqual([...years], [2027, 2026, 2025, 2023])
    assert.deepEqual(ordered((await run(scope.tables, 'agency_demographics_DVSV')).rows), ordered((await run(full, 'agency_demographics_DVSV')).rows))
  }
})
test('annual services skip only covered, unselected years proven by eligible shelter enrollments', () => {
  const eligible = enrollments.slice(0, 3)
  const column = 'cmps_dateofservice'
  assert.equal(redundantAnnualServiceYears(column, eligible, 2026, asOf),
    '(cmps_dateofservice lt 2024-07-01T00:00:00Z or cmps_dateofservice ge 2025-07-01T00:00:00Z) and (cmps_dateofservice lt 2026-07-01T00:00:00Z or cmps_dateofservice ge 2027-07-01T00:00:00Z)')
  assert.equal(redundantAnnualServiceYears(column, [], 2026, asOf), '')
})
