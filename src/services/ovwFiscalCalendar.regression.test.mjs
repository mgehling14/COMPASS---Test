import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import ts from 'typescript'
import React from 'react'
import * as JSX from 'react/jsx-runtime'
import { renderToStaticMarkup } from 'react-dom/server'

const catalog = JSON.parse(readFileSync(new URL('./reporting/legacyReportCatalog.json', import.meta.url), 'utf8'))
const monthly = catalog.reports.find((report) => report.id === 'ovw-monthly-report-exhibit-j-v26-1')
const params = { ReportPeriodStart: '2026-09-01', ReportPeriodEnd: '2026-09-30' }
function loader(dependencies = {}) {
  const cache = new Map()
  function load(name) {
    if (name in dependencies) return dependencies[name]
    if (cache.has(name)) return cache.get(name)
    if (name.endsWith('.json')) return JSON.parse(readFileSync(new URL('./reporting/' + name, import.meta.url), 'utf8'))
    let source
    try { source = readFileSync(new URL('./reporting/' + name + '.ts', import.meta.url), 'utf8') }
    catch { source = readFileSync(new URL('./reporting/' + name + '.tsx', import.meta.url), 'utf8') }
    const module = { exports: {} }; cache.set(name, module.exports)
    vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText, {
      module, exports: module.exports, Date, Map, Set, WeakMap, Intl, AbortController, setTimeout, structuredClone,
      require(key) {
        if (key === 'react') return React
        if (key === 'react/jsx-runtime') return JSX
        if (key === '../desDvReport') return { ...load('../desDvReport'), currentReportDate: () => '2026-10-20' }
        if (key === './reporting/reportDateDisplay') return load('reportDateDisplay')
        if (key.startsWith('./')) return load(key.slice(2))
        throw Error('Unexpected dependency ' + key)
      },
    })
    return module.exports
  }
  return load
}
const load = loader(), calendar = load('ovwFiscalCalendar'), planner = load('reportPlan')

test('OVW fiscal years reset October 1, use ending-year names and October-based quarters', () => {
  for (const [day, year, quarter] of [
    ['2025-09-30', 2025, 'Q4'], ['2025-10-01', 2026, 'Q1'], ['2025-12-31', 2026, 'Q1'],
    ['2026-01-01', 2026, 'Q2'], ['2026-03-31', 2026, 'Q2'], ['2026-04-01', 2026, 'Q3'],
    ['2026-06-30', 2026, 'Q3'], ['2026-07-01', 2026, 'Q4'], ['2026-09-30', 2026, 'Q4'], ['2026-10-01', 2027, 'Q1'],
  ]) assert.deepEqual(JSON.parse(JSON.stringify(calendar.ovwFiscalPeriod(day))), { fiscalYear: year, quarter }, day)
  for (const value of ['', 'invalid', '2026-02-30', '0001-01-01']) assert.throws(() => calendar.ovwFiscalPeriod(value), /valid date/)
})

test('calendar includes complete requested fiscal years, valid month ends/leap days and earlier service months without duplicates', () => {
  const rows = calendar.buildOvwFiscalCalendar(params, [{ DateofService: '2024-02-29' }, { DateofService: '2024-02-05' },
    { DateofService: '2025-10-02T10:00:00Z' }, { DateofService: '0001-01-01' }, { DateofService: 'bad' }])
  assert.equal(rows.length, 13)
  assert.equal(rows.filter((row) => row.Fiscal_Year === 2026).length, 12)
  assert.equal(rows.find((row) => row.State_MStart === '2024-02-01').State_MEnd, '2024-02-29')
  assert.equal(rows.find((row) => row.State_MStart === '2026-02-01').State_MEnd, '2026-02-28')
  assert.equal(rows[0].Quarter, 'Q2')
  assert.equal(rows.every((row) => row.ANL_MStart === null && row.ANL_MEnd === null), true, 'do not infer an unconfirmed agency calendar')
  const cross = calendar.buildOvwFiscalCalendar({ ReportPeriodStart: '2026-09-30', ReportPeriodEnd: '2026-10-01' }, [])
  assert.equal(cross.length, 24)
  assert.throws(() => calendar.buildOvwFiscalCalendar({ ...params, ReportPeriodEnd: '2026-08-30' }, []), /valid OVW/)
})

test('OVW Monthly and DQ plans enable every date-dependent dataset; unrelated calendars and capacity stay deferred', () => {
  for (const report of catalog.reports.filter((report) => calendar.usesOvwFiscalCalendar(report))) {
    const plan = planner.planLegacyReport(report, catalog)
    assert.equal(Object.values(plan.datasets).every((dataset) => !dataset.unavailable), true)
    assert.ok(plan.required.Ref_Dates.includes('State_MStart'))
    assert.ok(plan.required.Services.includes('DateofService'))
  }
  const other = catalog.reports.find((report) => !calendar.usesOvwFiscalCalendar(report) && Object.values(planner.planLegacyReport(report, catalog).datasets).some((dataset) => dataset.unavailable.includes('Ref_Dates')))
  assert.ok(other, 'unconfirmed non-OVW calendar remains deferred')
  const synthetic = { ...monthly, datasets: [{ ...monthly.datasets[0], dependencies: ['table:Ref_ShelterCapacity'], requirements: { Ref_ShelterCapacity: ['BudgetAmt'] } }] }
  assert.match(planner.planLegacyReport(synthetic, catalog).datasets[monthly.datasets[0].name].unavailable, /Ref_ShelterCapacity/)
})

function fixture() {
  const snapshot = { tables: Object.fromEntries(Object.keys(catalog.tables).map((name) => [name, []])),
    unavailable: { Ref_Dates: 'Deferred', Ref_ShelterCapacity: 'Budget/capacity is deferred' }, warnings: [], displayIds: {} }
  function client(key, dates, end = null) {
    snapshot.tables.Client_Profile.push({ document_id: key, first_name: key, last_name: 'Client', dob: '1950-01-01', disability: null, race: 'White', ethnicity: 'Not Hispanic/Latino', gender: 'Female' })
    const pe = 'pe-' + key
    snapshot.tables.ProgramEnrollment.push({ RecordID: pe, Program: 'DVSTOP', ProgramType: 'Residential', ClientType: 'Adult', ServiceStartDate: dates[0], ServiceEndDate: end,
      AbuseStatus: 'Primary Victim', OVWClientServedStatus: 'Client Fully Served', ExitDestination: 'Rental by client', ClientSpecialClassification: 'None of the Above', VictimType: 'Elder Abuse/Neglect/Exploitation', RelationshiptoAbuser: 'Spouse' })
    snapshot.tables.documents.push({ RecordId: pe, ParentId: key })
    for (const [index, day] of dates.entries()) {
      const id = 'sv-' + key + '-' + index
      snapshot.tables.Services.push({ RecordID: id, DateofService: day, ProgramEnrollment: 'DVSTOP | ' + pe, Funder: 'OVW-Late Life', InHours: .5, Service: 'Intake', ServiceCategory: 'Intake & Discharge', ServiceCost: null })
      snapshot.tables.Links.push({ LinkFromId: id, LinkToId: pe })
    }
    return pe
  }
  client('new-september', ['2026-09-10'])
  client('counted-earlier', ['2025-11-02', '2026-09-12', '2026-10-03'])
  client('prior-fiscal', ['2025-09-12', '2026-09-13'])
  const older = client('older-service', ['2024-12-01'], '2026-09-25')
  snapshot.tables.BedEnrollment.push({ RecordID: 'bed-old', ProgramEnrollment: 'DVSTOP | ' + older, CheckInDate: '2026-09-01', CheckOutDate: '2026-09-03' })
  snapshot.tables.Links.push({ LinkFromId: 'bed-old', LinkToId: older })
  snapshot.tables.Helpline.push({ RecordID: 'call', Program: 'DVSTOP', DateOfContact: '2026-09-15', CompleteOVWLateLifeAbuseScreening: 'Yes', CallerOver50YrsOld: 'Yes', AbuserIsSpousePartnerOrCloseRelative: 'Yes', HasCallerExperiencedRecentDVorSVorElderAbuse: 'Yes' })
  snapshot.tables.documents.push({ RecordId: 'call', ParentId: 'new-september' })
  return snapshot
}

async function run(snapshot, parameters = params) {
  let loaded
  const runtime = loader({ reportDataverse: { loadReportSnapshot: async (required) => { loaded = required; return structuredClone(snapshot) } } })
  const result = await runtime('runLegacyReport').runLegacyReport(monthly, catalog, parameters, {}, new AbortController().signal, () => {})
  return { result, loaded }
}

test('OVW native calculations and all eight RDL sections render after enabling the fiscal calendar', async () => {
  const snapshot = fixture(), before = JSON.stringify(snapshot), { result, loaded } = await run(snapshot)
  assert.ok(loaded.Ref_Dates)
  for (const dataset of monthly.datasets) assert.equal(result.datasets[dataset.name].unavailable, undefined, dataset.name + ': ' + result.datasets[dataset.name].unavailable)
  const people = result.datasets.OVW_02_demographics.rows
  assert.deepEqual(Array.from(people, (row) => row.Client_ProfileID).sort(), ['new-september', 'prior-fiscal'])
  assert.equal(people.every((row) => row.Fiscal_Year === 2026 && row.Quarter === 'Q4'), true)
  assert.equal(result.datasets.OVW_04_bednights.rows[0].Client_ProfileID, 'older-service', 'keep older service history for bed eligibility')
  assert.equal(result.datasets.OVW_EXITS.rows[0].Client_ProfileID, 'older-service', 'keep older service history for exits')
  assert.equal(result.datasets.OVW_05_calls.rows.length, 1)
  assert.ok(result.warnings.some((warning) => warning.includes('October 1–September 30')))
  const View = load('LegacyReportView').default
  const html = renderToStaticMarkup(React.createElement(View, { report: monthly, parameters: params, result, expandDetails: true }))
  assert.equal((html.match(/<table/g) || []).length, 8)
  assert.doesNotMatch(html, /No zero totals|unavailable, not a zero|Report expression needs review/)
  assert.equal(JSON.stringify(snapshot), before, 'never mutate source data or write calendar records')
})

test('October starts a new yearly client count rather than repeating the September fiscal year', async () => {
  const { result } = await run(fixture(), { ReportPeriodStart: '2026-10-01', ReportPeriodEnd: '2026-10-31' })
  assert.equal(result.datasets.OVW_02_demographics.unavailable, undefined)
  const rows = result.datasets.OVW_02_demographics.rows
  assert.equal(rows.length, 1); assert.equal(rows[0].Client_ProfileID, 'counted-earlier')
  assert.equal(rows[0].Fiscal_Year, 2027); assert.equal(rows[0].Quarter, 'Q1')
})

test('calendar support does not hide a failed real-table read behind zero counts', async () => {
  const snapshot = fixture(); snapshot.unavailable.Client_Profile = 'Profile read failed'
  const { result } = await run(snapshot)
  assert.match(result.datasets.OVW_02_demographics.unavailable, /Profile read failed/)
  assert.equal(result.datasets.OVW_02_demographics.rows, undefined)
})

test('only the retired top prototype is removed; the report library and its DES report remain', () => {
  const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8')
  assert.doesNotMatch(app, /import DesDvReportPanel|<DesDvReportPanel/)
  assert.match(app, /<LegacyReportsPanel/)
  assert.ok(catalog.reports.some((report) => report.id === 'des-dv-monthly-report-exhibit-e-v26-0'))
  const panel = readFileSync(new URL('./reporting/LegacyReportsPanel.tsx', import.meta.url), 'utf8')
  assert.match(panel, /ovwCalendar \? \(\s*<p/)
})

test('ACJC age evidence identifies both services tied at the latest date', async () => {
  const snapshot = fixture()
  for (const row of snapshot.tables.ProgramEnrollment) row.Program = 'CAAFA Shelter'
  for (const row of snapshot.tables.Services) row.ProgramEnrollment = row.ProgramEnrollment.replace('DVSTOP', 'CAAFA Shelter')
  const original = snapshot.tables.Services.find(row => row.RecordID === 'sv-new-september-0')
  for (const [id, date] of [['tie', '2026-09-10'], ['earlier', '2026-09-01']]) {
    snapshot.tables.Services.push({ ...original, RecordID: id, DateofService: date })
    snapshot.tables.Links.push({ LinkFromId: id, LinkToId: 'pe-new-september' })
  }
  const runtime = loader({ reportDataverse: { loadReportSnapshot: async () => snapshot } })
  const acjc = catalog.reports.find(entry => entry.id.startsWith('acjc-'))
  const result = await runtime('runLegacyReport').runLegacyReport(acjc, catalog, params, {}, new AbortController().signal, () => {})
  const age = result.datasets.AgeAtTimeOfService.rows.find(row => row.Client_ProfileID === 'new-september')
  assert.ok(age)
  const contributing = result.expandCalculationRows([age], 'Fields!MaxDateOfService.Value')
  assert.equal(contributing.length, 2)
  assert.ok(contributing.every(row => row.DateOfService === age.MaxDateOfService))
})

test('Exhibit E DQ uses authored first-served rows, status aggregation, period hours and actual enrollment exits', async () => {
  const snapshot = fixture()
  for (const table of Object.keys(snapshot.tables)) snapshot.tables[table] = []
  function addEnrollment(person, pe, program, from, to, extra = {}) {
    if (!snapshot.tables.Client_Profile.some(r => r.document_id === person)) snapshot.tables.Client_Profile.push({ document_id: person, last_name: 'Test', first_name: 'Sample' })
    snapshot.tables.ProgramEnrollment.push({ RecordID: pe, Program: program, ProgramType: 'Residential', ProjectType: 'Emergency Shelter', ClientType: 'Adult', TANFEligible: 'Yes', EnrollmentStatus: 'Enrolled', ServiceStartDate: from, ServiceEndDate: to, ...extra })
    snapshot.tables.documents.push({ RecordId: pe, ParentId: person })
  }
  const firstExit = '00000000-0000-4000-9000-000000000001', secondExit = '00000000-0000-4000-9000-000000000002'
  snapshot.recordSources = { [firstExit]: 'ProgramEnrollment', [secondExit]: 'ProgramEnrollment' }
  snapshot.displayIds = { [firstExit]: 'PE-000001', [secondExit]: 'PE-000002' }
  addEnrollment('carry', firstExit, 'CAAFA Shelter', '2024-12-01', '2026-09-07', { ExitDestination: 'Rental housing', DischargeStatus: 'Completed', SafeLoc: 'Yes' })
  addEnrollment('carry', secondExit, 'CAAFA Shelter', '2025-01-01', '2026-09-01', { ExitDestination: 'Emergency shelter', DischargeStatus: 'Transferred', SafeLoc: 'No' })
  addEnrollment('carry', 'open-concurrent', 'CAAFA Outreach', '2026-07-01', null)

  addEnrollment('new', 'pe-2', 'Faith House', '2026-09-04', null)
  addEnrollment('new', 'pe-3', 'Faith House', '2024-02-01', '2024-02-02', { EnrollmentStatus: 'Turnaway', ReasonTurnedAway: 'At capacity', SafeLoc: 'Yes' })
  addEnrollment('outreach', 'pe-4', 'CAAFA Outreach', '2025-01-01', null)
  for (const [i, day, hours] of [[1, '2026-09-05', 2], [2, '2026-09-05', 1], [3, '2026-09-20', 8]]) {
    snapshot.tables.Services.push({ RecordID: 'svc-' + i, DateofService: day, ProgramEnrollment: 'CAAFA Outreach | PE-4', InHours: hours })
    snapshot.tables.Links.push({ LinkFromId: 'svc-' + i, LinkToId: 'pe-4' })
  }
  const runtime = loader({ reportDataverse: { loadReportSnapshot: async () => structuredClone(snapshot) } })
  const execute = async (id, dates = params) => {
    const report = runtime('nativeDesDvPlan').prepareNativeDesDvReport(catalog.reports.find(r => r.id === id))
    const result = await runtime('runLegacyReport').runLegacyReport(report, catalog, dates, {}, new AbortController().signal, () => {})
    assert.ok(report.datasets.every(d => Array.isArray(result.datasets[d.name].rows)))
    const html = renderToStaticMarkup(React.createElement(load('LegacyReportView').default, { report, parameters: dates, result, expandDetails: true }))
    assert.doesNotMatch(html, /No zero totals|Report expression needs review|unavailable, not a zero/)
    if (id.includes('client-exits') && dates === params) {
      for (const printAllPages of [false, true]) {
        const rendered = renderToStaticMarkup(React.createElement(load('LegacyReportView').default, { report, parameters: dates, result, printAllPages, onOpenRecord() {} }))
        for (const value of ['09/07/2026', '09/01/2026', 'Rental housing', 'Completed', 'Emergency shelter', 'Transferred', 'Distinct clients exited: 1']) assert.ok(rendered.includes(value), value)
        for (const id of ['PE-000001', 'PE-000002']) assert.ok(rendered.includes('class="impact-roster-record-link">' + id + '</button>'))
      }
    }
    return result.datasets
  }
  const client = 'des-dv-client-dq-exhibit-e-v25-0', exit = 'des-dv-client-exits-dq-exhibit-e-v25-0'
  const served = await execute(client), servedRows = served.DES_DV_monthly_02_data.rows
  assert.deepEqual(Array.from(servedRows, r => r.Client_RecordID).sort(), ['new', 'outreach'])
  assert.equal(servedRows.find(r => r.Client_RecordID === 'new').Turnaway_Status, '1-No Room', 'authored view aggregates status across client history')
  assert.equal(served.DES_DV_monthly_02_MCBAHours.rows[0].MCBA_Hours_Served, 11, 'all eligible service hours in the selected period')
  const exited = (await execute(exit)).DES_DV_monthly_02_data.rows
  assert.deepEqual([...new Set(exited.map(r => r.Client_RecordID))], ['carry'])
  assert.deepEqual(Array.from(exited, r => [r.T2_RecordID, r.Safe_Location_Status]), [[firstExit, '1-Safe/Stable Location'], [secondExit, '2-Not Safe/Unknown']])
  const october = { ReportPeriodStart: '2026-10-01', ReportPeriodEnd: '2026-10-31' }
  const octoberExits = (await execute(exit, october)).DES_DV_monthly_02_data.rows
  assert.equal(octoberExits.length, 0, 'open enrollment never produces an exit')
  const octoberServed = (await execute(client, october)).DES_DV_monthly_02_data.rows
  assert.ok(octoberServed.some(r => r.Client_RecordID === 'new' && r.MonthServed === '2026-10-01'), 'open shelter enrollment carries over without a new service')
})

test('Exhibit E DQ source plans keep true exits independent of service data and explicitly load outreach precedence', async () => {
  const snapshot = fixture()
  snapshot.unavailable.Services = 'Service read failed.'
  const runtime = loader({ reportDataverse: { loadReportSnapshot: async () => structuredClone(snapshot) } })
  const plan = runtime('nativeDesDvPlan')
  for (const id of [plan.EXHIBIT_E_CLIENT_DQ_ID, plan.EXHIBIT_E_EXITS_DQ_ID]) {
    const report = catalog.reports.find(r => r.id === id), planned = planner.planLegacyReport(report, catalog)
    const fields = id === plan.EXHIBIT_E_EXITS_DQ_ID ? plan.EXHIBIT_E_EXIT_REQUIREMENTS : plan.EXHIBIT_E_HOUR_REQUIREMENTS
    for (const [table, names] of Object.entries(fields)) assert.ok(names.every(field => planned.required[table].includes(field)))
    const result = await runtime('runLegacyReport').runLegacyReport(report, catalog, params, {}, new AbortController().signal, () => {})
    if (id === plan.EXHIBIT_E_EXITS_DQ_ID) {
      assert.deepEqual(Object.keys(planned.required).sort(), ['Client_Profile', 'ProgramEnrollment'])
      assert.ok(Array.isArray(result.datasets.DES_DV_monthly_02_data.rows))
    } else assert.match(result.datasets.DES_DV_monthly_02_MCBAHours.unavailable, /Service read failed/)
  }
})

test('served check keeps earliest source ties, fiscal reset and historical enrollment flags while hours retain every service', () => {
  const snapshot = { Client_Profile: [{ document_id: 'a' }, { document_id: 'b' }], documents: [{ ParentId: 'a', RecordId: 'outreach' }, { ParentId: 'b', RecordId: 'other' }],
    ProgramEnrollment: [{ RecordID: 'outreach', ServiceStartDate: '2024-01-01' }, { RecordID: 'other', ServiceStartDate: '2024-01-01' }],
    Services: [], Links: [] }
  for (const [id, date, enrollment] of [['other', '2024-01-01', 'other'], ['history', '2025-09-30', 'outreach'], ['last', '2026-09-30', 'outreach'], ['first', '2026-01-01', 'outreach'], ['equal', '2026-01-01', 'outreach'], ['reset', '2026-10-01', 'outreach']]) {
    snapshot.Services.push({ RecordID: id, DateofService: date, ProgramEnrollment: 'CAAFA Outreach' })
    snapshot.Links.push({ LinkFromId: id, LinkToId: enrollment })
  }
  const scoped = calendar.desExhibitEDqServedScope(snapshot, params)
  assert.deepEqual(Array.from(scoped.Services, r => r.RecordID), ['history', 'first', 'reset'])
  assert.deepEqual(Array.from(scoped.ProgramEnrollment, r => r.RecordID), ['outreach'])
  assert.equal(snapshot.Services.length, 6)
})
