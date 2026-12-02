import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import ts from 'typescript'

const moduleCache = new Map()
function load(path) {
  if (moduleCache.has(path.href)) return moduleCache.get(path.href).exports
  if (path.pathname.endsWith('.json')) return JSON.parse(readFileSync(path, 'utf8'))
  if (path.pathname.endsWith('/reportDataverse') || path.pathname.endsWith('/auth') || path.pathname.endsWith('/dataSourcesInfo')) return {}
  const source = readFileSync(new URL(path.href + '.ts'), 'utf8').replaceAll('import.meta.env', '({})')
  const module = { exports: {} }
  moduleCache.set(path.href, module)
  const script = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true,
  } }).outputText
  vm.runInNewContext(script, {
    module, exports: module.exports, AbortController, DOMException, Date, URL, console, setTimeout, clearTimeout,
    require(name) {
      if (name === '@microsoft/power-apps/data') return { getClient: () => ({}) }
      if (name.startsWith('.')) return load(new URL(name, path))
      throw new Error(`Unexpected dependency ${name}`)
    },
  }, { filename: path.pathname })
  return module.exports
}
const { calculateQuarterlyDes } = load(new URL('./reporting/quarterlyDes', import.meta.url))
const octoberQuarter = { fiscalYear: 2027, quarter: 1, start: '2026-10-01', end: '2026-12-31', yearStart: '2026-10-01', calendar: 'October' }
const januaryQuarter = { ...octoberQuarter, quarter: 2, start: '2027-01-01', end: '2027-03-31' }

function fixture(defaultProgram = 'Faith House') {
  const snapshot = {
    tables: { Client_Profile: [], ProgramEnrollment: [], documents: [], Links: [], Services: [], BedEnrollment: [], Event: [], Helpline: [], ShelterScreening: [] },
    warnings: [], unavailable: {}, unavailableFields: {}, displayIds: {},
  }
  let sequence = 0
  function row(table, fields, key = 'RecordID') {
    const id = `00000000-0000-4000-8000-${String(++sequence).padStart(12, '0')}`
    snapshot.displayIds[id] = `${table}-${sequence}`
    snapshot.tables[table].push({ [key]: id, ...fields })
    return id
  }
  function client(fields = {}) {
    return row('Client_Profile', { dob: '1990-01-01', race: 'White', gender: 'Female', first_name: 'Private', last_name: 'Person', ...fields }, 'document_id')
  }
  function enrollment(clientId, fields = {}) {
    const id = row('ProgramEnrollment', {
      Program: defaultProgram, ServiceStartDate: '2026-10-01', ServiceEndDate: null,
      EnrollmentStatus: 'Enrolled', ClientType: 'Adult', Funder: 'Non-VOCA', ...fields,
    })
    snapshot.tables.documents.push({ RecordId: id, ParentId: clientId })
    return id
  }
  function linked(table, enrollmentId, fields) {
    const id = row(table, fields)
    snapshot.tables.Links.push({ LinkFromId: id, LinkToId: enrollmentId })
    return id
  }
  function service(enrollmentId, fields = {}) {
    return linked('Services', enrollmentId, {
      DateofService: '2026-10-01', Minutes: 15, ServiceCategory: 'Intake & Discharge', Service: 'Intake', MeetingMode: 'In person', ...fields,
    })
  }
  function bed(enrollmentId, fields) {
    return linked('BedEnrollment', enrollmentId, { CheckOutDate: null, ...fields })
  }
  function direct(table, clientId, fields) {
    const id = row(table, fields)
    if (clientId) snapshot.tables.documents.push({ RecordId: id, ParentId: clientId })
    return id
  }
  const run = (overrides = {}, signal) => calculateQuarterlyDes({
    family: defaultProgram === 'REACH Center' ? 'des-sv' : 'des-dv', asOf: '2027-04-01', program: '', period: octoberQuarter, snapshot: { ...snapshot }, ...overrides,
  }, signal)
  return { snapshot, row, client, enrollment, service, bed, direct, run }
}
const metric = (result, label) => result.metrics.find((item) => item.label === label).value
const section = (result, id) => result.sections.find((item) => item.id === id)
const download = (result, id) => result.downloads.find((item) => item.id === id)
const sum = (rows, key = 'Contribution') => rows.reduce((total, row) => total + Number(row[key] ?? 0), 0)
const copied = (rows, map) => Array.from(rows, map)
const agree = (rows) => Array.from(rows).sort()

test('Exhibit F preserves October reset, same-day precedence, January exclusion, and both transfer contributions', async () => {
  const f = fixture()
  const transfer = f.client({ dob: '2008-11-01' })
  const outreach = f.enrollment(transfer, { Program: 'CAAFA Outreach', ServiceStartDate: '2026-09-01' })
  f.service(outreach, { DateofService: '2026-09-20' })
  const first = f.service(outreach, { DateofService: '2026-10-10', Funder: 'SASP' })
  const shelter = f.enrollment(transfer, { Program: 'Autumn House', ProjectType: 'Transitional Housing', ServiceStartDate: '2026-11-01' })
  f.enrollment(transfer, { Program: 'CAAFA Shelter', ServiceStartDate: '2026-11-02' })
  const tie = f.client()
  f.service(f.enrollment(tie, { Program: 'DV Outreach' }))
  f.enrollment(tie, { Program: 'Faith House', ProjectType: 'Transitional Housing' })
  const reset = f.client({ dob: null, race: 'Asian' })
  f.enrollment(reset, { Program: 'DVSTOP', ServiceStartDate: '2022-01-01', TANFEligible: null })
  f.enrollment(f.client(), { Program: 'REACH Center' })
  f.enrollment(f.client(), { Program: 'DVSTOP', ProgramType: 'Hotline' })
  f.enrollment(f.client(), { ServiceStartDate: '2027-01-01' })
  f.enrollment(f.client(), { EnrollmentStatus: 'Waiting List' })

  const result = await f.run(), rows = download(result, 'clients').rows
  assert.equal(metric(result, 'Clients counted on fiscal-year served ledger'), 3)
  assert.equal(sum(rows, 'ProgramContribution'), 4)
  assert.equal(sum(rows, 'ReportContribution'), 3)
  assert.deepEqual(agree(rows.filter((row) => row.ClientGUID === transfer).map((row) => row.SourceID)), [first, shelter])
  assert.equal(rows.find((row) => row.SourceID === first).Program, 'DV Outreach')
  assert.equal(rows.find((row) => row.SourceID === first).AgeAtCount, 17)
  assert.equal(rows.find((row) => row.SourceID === shelter).Program, 'Autumn House Transitional')
  assert.equal(rows.find((row) => row.SourceID === shelter).AgeAtCount, 18)
  assert.equal(rows.find((row) => row.SourceID === shelter).ReportContribution, 1)
  assert.equal(rows.find((row) => row.ClientGUID === tie).Program, 'Faith House Transitional')
  assert.equal(rows.find((row) => row.ClientGUID === reset).QualifyingDate, '2026-10-01')
  assert.equal(rows.find((row) => row.ClientGUID === reset).AgeBand, 'Unknown adult')
  assert.ok(rows.every((row) => !JSON.stringify(row).includes('Private')))
})

test('Exhibit F age bands use birthdays and preserve both unknown client types', async () => {
  const f = fixture()
  for (const [dob, type] of [
    ['2026-10-01', 'Child'], ['2013-10-02', 'Child'], ['2013-10-01', 'Child'], ['2008-10-02', 'Child'],
    ['2008-10-01', 'Adult'], ['2001-10-02', 'Adult'], ['2001-10-01', 'Adult'], ['1976-10-02', 'Adult'],
    ['1976-10-01', 'Adult'], ['1966-10-02', 'Adult'], ['1966-10-01', 'Adult'], [null, 'Child'],
    [null, 'Adult'], ['2026-10-02', 'Unknown'],
  ]) f.enrollment(f.client({ dob }), { ClientType: type })
  const result = await f.run()
  assert.deepEqual(copied(section(result, 'age').rows, (row) => [row.AgeBand, row.Clients]), [
    ['0–12', 2], ['13–17', 2], ['Unknown child', 1], ['18–24', 2], ['25–49', 2], ['50–59', 2], ['60+', 1], ['Unknown adult', 1], ['Unknown age and client type', 1],
  ])
})

test('Exhibit F actual Services, beds, Helpline, turnaways, and Events reconcile independently', async () => {
  const f = fixture()
  const client = f.client(), enrollment = f.enrollment(client, { Program: 'Autumn House Transitional' })
  const outsideProgram = f.enrollment(f.client(), { Program: 'REACH Center' })
  const firstService = f.service(enrollment, { DateofService: '2026-10-02', Minutes: 15, Funder: 'VOCA', ServiceCategory: 'Case Management', Service: 'Safety Planning' })
  const secondService = f.service(enrollment, { DateofService: '2026-10-03', Minutes: 30, Funder: 'DES DV', ServiceCategory: 'Safety & Crisis Response', Service: 'Physcial Safety Planning' })
  f.service(outsideProgram, { DateofService: '2026-10-02' })
  f.service(enrollment, { DateofService: 'bad input' })
  const beds = [
    f.bed(enrollment, { CheckInDate: '2026-09-29', CheckOutDate: '2026-10-02' }),
    f.bed(enrollment, { CheckInDate: '2026-10-01', CheckOutDate: '2026-10-04' }),
  ]
  f.bed(enrollment, { CheckInDate: '2026-10-04' })
  const helpline = f.direct('Helpline', client, { Program: 'CAAFA Outreach', DateOfContact: '2026-10-01', CallerTurnaway: 'Yes' })
  const screening = f.direct('ShelterScreening', client, { ProgramScreening: 'DV Outreach', ScreenDate: '2026-10-01', PlacedInShelter: 'No', ShelterTurnawayReason: 'Caller Declined Shelter Space' })
  f.direct('ShelterScreening', client, { ProgramScreening: 'DV Outreach', ScreenDate: '2026-10-02', PlacedInShelter: 'Yes' })
  f.direct('Helpline', client, { Program: 'SV Helpline', DateOfContact: '2026-10-01', CallerTurnaway: 'Yes' })
  f.row('Event', { Program: 'Autumn House Transitional', EventDate: '2026-10-01', TotalAttendance: 7, TotalAdultAttendance: 5, TotalYouthAttendance: 2 })
  f.row('Event', { Program: 'Autumn House Transitional', EventDate: '2026-10-02', TotalAttendance: 0 })
  const result = await f.run({ asOf: '2026-10-04' })
  assert.equal(metric(result, 'Service records'), 2)
  assert.equal(metric(result, 'Clients receiving services this quarter'), 1)
  assert.equal(metric(result, 'Service hours'), 0.75)
  const services = download(result, 'services').rows
  assert.deepEqual(agree(services.map((row) => row.SourceID)), [firstService, secondService])
  assert.equal(sum(services, 'SubserviceRecipientContribution'), 1)
  assert.equal(sum(services, 'Minutes'), 45)
  const subservice = section(result, 'subservices').rows.find((row) => row.Program === 'Autumn House Transitional')
  assert.deepEqual([subservice.Subservice, subservice.Clients, subservice.Services, subservice.Hours], ['Physical Safety Planning', 1, 2, 0.75])
  assert.equal(metric(result, 'Completed bednights'), 4)
  assert.equal(metric(result, 'Shelter utilization'), null)
  assert.deepEqual(agree(download(result, 'beds').rows.map((row) => row.SourceID)), beds)
  assert.equal(sum(download(result, 'beds').rows), 4)
  assert.equal(metric(result, 'Helpline calls'), 1)
  assert.equal(metric(result, 'Unmet shelter requests'), 2)
  assert.deepEqual(agree(download(result, 'turnaways').rows.map((row) => row.SourceID)), [helpline, screening])
  assert.ok(section(result, 'turnaways').rows.some((row) => row.Reason === 'Reason not recorded'))
  assert.equal(metric(result, 'Events'), 2)
  assert.equal(metric(result, 'Event attendance'), 7)
  assert.ok(result.warnings.some((warning) => /Overlapping bed enrollments/.test(warning)))
  assert.ok(result.warnings.some((warning) => /Both source records remain counted/.test(warning)))
  assert.ok(result.warnings.some((warning) => /invalid date/.test(warning)))
})

test('Exhibit C uses real pre-reset service, October-year first service history and under-18 reconciliation', async () => {
  const f = fixture('REACH Center')
  const carry = f.client(), carryEnrollment = f.enrollment(carry, { ServiceStartDate: '2024-01-01' })
  const prior = f.service(carryEnrollment, { DateofService: '2024-10-05' })
  const teen = f.client({ dob: '2009-11-02', gender: 'Non-binary' })
  const teenEnrollment = f.enrollment(teen, {
    ClientType: 'Adult', ServiceStartDate: '2026-09-01', VictimType: 'Sexual Assault|Domestic Violence',
    HowdidSVHelplineCallerhearaboutus: 'Family/Friend',
  })
  const first = f.service(teenEnrollment, { DateofService: '2026-11-01', Funder: 'OVW-Late Life' })
  f.service(teenEnrollment, { DateofService: '2027-01-01' })
  const future = f.client()
  f.service(f.enrollment(future, { ServiceStartDate: '2026-09-01' }), { DateofService: '2027-01-03' })
  f.enrollment(f.client(), { ServiceStartDate: '2026-09-01' })
  f.service(f.enrollment(f.client(), { Program: 'DV Outreach' }))
  f.service(f.enrollment(f.client(), { EnrollmentStatus: 'Turnaway' }))
  f.service(f.enrollment(f.client(), { ServiceStartDate: '2026-10-03' }), { DateofService: '2026-10-02' })
  const q1 = await f.run(), clients = download(q1, 'clients').rows
  assert.equal(metric(q1, 'Clients counted on fiscal-year served ledger'), 2)
  assert.equal(metric(q1, 'Clients receiving services this quarter'), 3)
  assert.equal(clients.find((row) => row.ClientGUID === carry).QualifyingDate, '2026-10-01')
  assert.equal(clients.find((row) => row.ClientGUID === carry).SourceServiceID, prior)
  assert.equal(clients.find((row) => row.ClientGUID === teen).QualifyingDate, '2026-11-01')
  assert.equal(clients.find((row) => row.ClientGUID === teen).SourceID, first)
  assert.equal(clients.find((row) => row.ClientGUID === teen).AgeAtCount, 16)
  assert.equal(clients.find((row) => row.ClientGUID === teen).ReferralSource, 'Family/Friend')
  assert.equal(clients.find((row) => row.ClientGUID === teen).Victimization, 'Sexual Assault|Domestic Violence')
  assert.equal(section(q1, 'age').rows.reduce((total, row) => total + row.Clients, 0), 1)
  assert.ok(section(q1, 'reach-age-reconciliation').rows.some((row) => row.Group.includes('Under 18') && row.Clients === 1))
  const q2 = await f.run({ period: januaryQuarter })
  assert.deepEqual(copied(download(q2, 'clients').rows, (row) => row.ClientGUID), [future])
  assert.equal(metric(q2, 'Clients receiving services this quarter'), 2)
})

test('Exhibit C combines historical Helpline and phone encounter rows across enrollments, preserving service totals', async () => {
  const f = fixture('REACH Center')
  const client = f.client(), first = f.enrollment(client), second = f.enrollment(client)
  const phone = { DateofService: '2026-10-05', MeetingMode: 'Phone', Time: '09:45' }
  const firstEncounter = [f.service(first, phone), f.service(second, phone), f.service(second, { ...phone, Time: '09:45:00' })]
  f.service(first, { ...phone, Time: '10:15' })
  f.service(first, { ...phone, MeetingMode: 'In person' })
  f.service(f.enrollment(f.client()), phone)
  const history = f.direct('Helpline', client, { Program: 'SV Helpline', DateOfContact: '2026-10-05', TimeOfContact: '09:45' })
  const result = await f.run(), calls = download(result, 'calls').rows
  assert.equal(metric(result, 'Helpline calls'), 4)
  assert.equal(metric(result, 'Service records'), 6)
  assert.equal(metric(result, 'Service hours'), 1.5)
  assert.equal(metric(result, 'Events'), 0)
  assert.equal(metric(result, 'Event attendance'), 0)
  assert.equal(sum(calls), 4)
  assert.deepEqual(copied(section(result, 'helpline-calls').rows, (row) => [row.Source, row.Calls]), [
    ['Historical Helpline records', 1], ['Phone Service encounters', 3], ['Total', 4],
  ])
  assert.equal(calls.find((row) => row.SourceID === history).Contribution, 1)
  const members = calls.filter((row) => firstEncounter.includes(row.SourceID))
  assert.equal(members.length, 3)
  assert.equal(new Set(members.map((row) => row.CountKey)).size, 1)
  assert.equal(sum(members), 1)
  assert.ok(members.every((row) => row.PossibleCrossSourceOverlap === 'Yes'))
  f.service(first, { ...phone, Time: null })
  const incomplete = await f.run()
  assert.equal(metric(incomplete, 'Helpline calls'), null)
  assert.match(download(incomplete, 'calls').unavailable, /valid time of service/)
  assert.equal(metric(incomplete, 'Service records'), 7)
})

test('Unavailable optional or failed tables affect only dependent counts and a cancellation resolves no report', async () => {
  const f = fixture()
  const enrollment = f.enrollment(f.client())
  f.service(enrollment, { Minutes: null })
  const screening = f.direct('ShelterScreening', '', { ProgramScreening: 'Faith House', ScreenDate: '2026-10-01', PlacedInShelter: 'No' })
  f.snapshot.unavailable.Event = 'Event read denied'
  f.snapshot.unavailableFields['Helpline.CallerTurnaway'] = 'Outcome mapping absent'
  const result = await f.run()
  assert.equal(metric(result, 'Events'), null)
  assert.match(download(result, 'events').unavailable, /read denied/)
  assert.equal(metric(result, 'Event attendance'), null)
  assert.equal(metric(result, 'Unmet shelter requests'), null)
  assert.equal(download(result, 'screening-turnaways').rows[0].SourceID, screening)
  assert.equal(metric(result, 'Helpline calls'), 0)
  assert.equal(metric(result, 'Clients counted on fiscal-year served ledger'), 1)
  assert.equal(metric(result, 'Service records'), 1)
  assert.equal(metric(result, 'Service hours'), null)
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(f.run({}, controller.signal), { name: 'AbortError' })
})
