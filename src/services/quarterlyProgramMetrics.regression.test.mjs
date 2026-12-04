import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import ts from 'typescript'

const cache = new Map()
function load(name) {
  if (name === '../services') return { SERVICE_CATEGORY_OPTIONS: ['Pet Services', 'Assessment'] }
  if (cache.has(name)) return cache.get(name)
  const path = name.startsWith('../') ? name.slice(3) : 'reporting/' + name
  const source = readFileSync(new URL(`./${path}.ts`, import.meta.url), 'utf8'), module = { exports: {} }
  cache.set(name, module.exports)
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2023 } }).outputText, { module, exports: module.exports, Date, Map, Set, WeakMap, structuredClone, require(key) { return load(key === './reporting/reportDateDisplay' ? 'reportDateDisplay' : key.startsWith('./') ? key.slice(2) : key) } })
  return module.exports
}
const { calculateQuarterlyProgramMetrics } = load('quarterlyProgramMetrics'), { quarterlyPeriod } = load('quarterlyPlan')
const guid = n => `66666666-6666-4666-8666-${String(n).padStart(12, '0')}`
function fixture(program = 'Autumn House', quarter = 1, asOf = '2027-08-01') {
  let next = 0
  const snapshot = { tables: Object.fromEntries(['Client_Profile', 'ProgramEnrollment', 'Services', 'BedEnrollment', 'Helpline', 'Event', 'documents', 'Links', 'Household', 'HouseholdHistory', 'HouseholdLinks'].map(name => [name, []])), unavailable: {}, unavailableFields: {}, displayIds: {}, warnings: [] }
  const input = { family: 'program-metrics', period: quarterlyPeriod('program-metrics', 2027, quarter), program, snapshot, asOf }
  const client = fields => { const id = guid(++next); snapshot.tables.Client_Profile.push({ document_id: id, dob: '1990-01-01', ...fields }); return id }
  const enrollment = (clientId, fields = {}) => { const id = guid(++next); snapshot.tables.ProgramEnrollment.push({ RecordID: id, Program: program, ProjectType: 'Emergency Shelter', ProgramType: 'Residential', ClientType: 'Adult', EnrollmentStatus: 'Enrolled', ServiceStartDate: input.period.start, ServiceEndDate: '', ...fields }); snapshot.tables.documents.push({ RecordId: id, ParentId: clientId }); return id }
  const service = (enrollmentId, fields = {}) => { const id = guid(++next); snapshot.tables.Services.push({ RecordID: id, DateofService: input.period.start, ServiceCategory: 'Pet Services', Minutes: 30, MeetingMode: 'In person', ...fields }); snapshot.tables.Links.push({ LinkFromId: id, LinkToId: enrollmentId }); return id }
  const bed = (enrollmentId, fields = {}) => { const id = guid(++next); snapshot.tables.BedEnrollment.push({ RecordID: id, CheckInDate: input.period.start, CheckOutDate: '2026-07-03', ...fields }); snapshot.tables.Links.push({ LinkFromId: id, LinkToId: enrollmentId }); return id }
  const head = (clientId, extraHead = '') => { const hh = guid(++next); snapshot.tables.Household.push({ RecordID: hh }); for (const cp of [clientId, extraHead].filter(Boolean)) { const id = guid(++next); snapshot.tables.HouseholdHistory.push({ RecordID: id, Status: 'Active', RelationshipToHoH: 'Self' }); snapshot.tables.HouseholdLinks.push({ RecordId: id, ClientId: cp, HouseholdId: hh }) } }
  return { input, snapshot, client, enrollment, service, bed, head, run: () => calculateQuarterlyProgramMetrics(input) }
}
const activity = (result, label) => result.sections.find(section => section.id === 'program-activity').rows.find(row => row.Measure === label).Value
const metric = (result, label) => result.metrics.find(row => row.label === label).value

test('July fiscal YTD independently deduplicates recurring clients and includes earlier-quarter clients', () => {
  const f = fixture('DV Outreach', 2), recurring = f.client(), earlier = f.client()
  const a = f.enrollment(recurring, { ProgramType: 'Non-Residential', ServiceStartDate: '2026-07-01' }), b = f.enrollment(earlier, { ProgramType: 'Non-Residential', ServiceStartDate: '2026-07-01' })
  f.service(a, { DateofService: '2026-07-10' }); f.service(a, { DateofService: '2026-10-10' }); f.service(b, { DateofService: '2026-07-20' })
  const result = f.run()
  assert.equal(metric(result, 'Clients served'), 1); assert.equal(metric(result, 'Distinct clients served, fiscal YTD'), 2)
  assert.equal(result.downloads.find(list => list.id === result.metrics[1].download).rows.length, 2)
  assert.equal(result.metrics[1].detail, '07/01/2026 through 12/31/2026')
})

test('Pet transfers use maximum per verified HoH, pet category hours sum stored minutes once', () => {
  const f = fixture(), cp = f.client(); f.head(cp)
  const a = f.enrollment(cp, { PetsToShelter: 'Yes', NumPets: 2 }), b = f.enrollment(cp, { PetsToShelter: 'Yes', NumPets: 3 })
  f.service(a); f.service(b, { Minutes: 45 })
  const result = f.run()
  assert.equal(activity(result, 'Pet parents'), 1); assert.equal(activity(result, 'Pets served'), 3); assert.equal(activity(result, 'Pet service hours'), 1.25)
  assert.ok(result.warnings.some(message => /differ across transfers/.test(message)))
})

test('Conflicting heads do not inflate pet totals and no exits is N/A', () => {
  const f = fixture(), cp = f.client(), other = f.client(); f.head(cp, other); f.enrollment(cp, { PetsToShelter: 'Yes', NumPets: 2 })
  const result = f.run(); assert.equal(activity(result, 'Pet parents'), null); assert.equal(activity(result, 'Pets served'), null); assert.equal(activity(result, 'Average length of stay (days)'), null)
})

test('Bednights exclude checkout/current day and average LOS uses distinct exiting clients', () => {
  const f = fixture('Autumn House', 1, '2026-07-03'), cp = f.client(), pe = f.enrollment(cp, { ServiceEndDate: '2026-07-03' })
  f.bed(pe)
  const result = f.run(); assert.equal(metric(result, 'Bednights'), 2); assert.equal(activity(result, 'Average length of stay (days)'), 2)
})

test('Non-REACH calls use Helpline only; events attendance never adds age/gender subtotals', () => {
  const f = fixture(), cp = f.client(), pe = f.enrollment(cp)
  f.service(pe, { MeetingMode: 'Phone', Time: '10:30' })
  f.snapshot.tables.Helpline.push({ RecordID: guid(900), Program: 'Autumn House', DateOfContact: '2026-07-12' })
  f.snapshot.tables.Event.push({ RecordID: guid(901), Program: 'Autumn House', EventDate: '2026-07-13', TotalAttendance: 10, TotalAdultAttendance: 10, TotalFemaleAttendance: 10 })
  const result = f.run(); assert.equal(activity(result, 'Calls'), 1); assert.equal(activity(result, 'Attendance'), 10)
})

test('Historical REACH calls before November 2026 combine Helpline and phone encounters', () => {
  const f = fixture('REACH Center'), cp = f.client(), pe = f.enrollment(cp, { ProgramType: 'Non-Residential' })
  f.service(pe, { MeetingMode: 'Phone', Time: '10:30' }); f.service(pe, { MeetingMode: 'Phone', Time: '10:30', ServiceCategory: 'Assessment' })
  f.snapshot.tables.Helpline.push({ RecordID: guid(900), Program: 'REACH Center', DateOfContact: '2026-07-12' })
  assert.equal(activity(f.run(), 'Calls'), 2)
})

test('Missing service minutes and denied source reads stay unavailable, not zero', () => {
  const f = fixture(), cp = f.client(), pe = f.enrollment(cp); f.service(pe, { Minutes: null })
  assert.equal(metric(f.run(), 'Service hours'), null)
  f.snapshot.unavailable.Event = 'Denied continuation'; f.snapshot.unavailable.Services = 'Denied page'
  const result = f.run(); assert.equal(metric(result, 'Clients served'), null); assert.equal(activity(result, 'Events'), null)
  assert.match(result.sections.find(row => row.id === 'program-services').unavailable, /Denied page/)
})

test('An unavailable relationship adapter is not misreported as zero clients or zero hours', () => {
  const f = fixture(), cp = f.client(), pe = f.enrollment(cp); f.service(pe)
  f.snapshot.unavailable.Links = 'Relationship read denied'
  const result = f.run(); assert.equal(metric(result, 'Clients served'), null); assert.equal(metric(result, 'Service hours'), null)
})

test('An ongoing or future quarter excludes future dated service and enrollment activity', () => {
  const f = fixture('DV Outreach', 1, '2026-07-15'), cp = f.client(), pe = f.enrollment(cp, { ProgramType: 'Non-Residential' })
  f.service(pe, { DateofService: '2026-07-16' }); assert.equal(metric(f.run(), 'Clients served'), 0)
  f.input.period = quarterlyPeriod('program-metrics', 2027, 2)
  assert.equal(metric(f.run(), 'Clients served'), 0)
})

test('Every current primary category stays visible at zero when no service occurred', () => {
  const f = fixture(), cp = f.client(), pe = f.enrollment(cp); f.service(pe)
  const rows = f.run().sections.find(section => section.id === 'program-services').rows
  const empty = rows.find(row => row.Category === 'Assessment'); assert.equal(empty.Clients, 0); assert.equal(empty.Hours, 0)
})

test('A standalone base-program event or call is not inferred to have no transitional activity', () => {
  const f = fixture('Autumn House Transitional')
  f.snapshot.tables.Event.push({ RecordID: guid(900), Program: 'Autumn House', EventDate: '2026-07-13', TotalAttendance: 10 })
  f.snapshot.tables.Helpline.push({ RecordID: guid(901), Program: 'Autumn House', DateOfContact: '2026-07-13' })
  const result = f.run(); assert.equal(activity(result, 'Events'), null); assert.equal(activity(result, 'Calls'), null)
})

test('combined programs deduplicate clients and preserve each qualifying contribution and standalone project boundary', () => {
  const f = fixture(), first = f.client(), second = f.client(), outside = f.client()
  f.input.programs = ['Autumn House', 'Autumn House Transitional', 'REACH Center']
  const shelter = f.enrollment(first), transfer = f.enrollment(first, { Program: 'Autumn House Transitional' })
  const reach = f.enrollment(second, { Program: 'REACH Center' })
  const unrelated = f.enrollment(outside, { Program: 'DVSTOP' })
  f.service(shelter); f.service(transfer); f.service(unrelated)
  f.service(reach, { MeetingMode: 'Phone', Time: '09:15' })
  f.service(reach, { MeetingMode: 'Phone', Time: '09:15' })
  f.bed(shelter)
  f.snapshot.tables.Event.push({ RecordID: guid(900), Program: 'Autumn House', EventDate: '2026-07-03', TotalAttendance: 4 })
  f.snapshot.tables.Helpline.push({ RecordID: guid(901), Program: 'Autumn House', DateOfContact: '2026-07-03' })
  const result = f.run()
  assert.equal(metric(result, 'Clients served'), 2)
  assert.equal(metric(result, 'Service hours'), 2)
  assert.equal(activity(result, 'Events'), 1)
  assert.equal(activity(result, 'Calls'), 2)
  for (const metric of result.metrics) {
    const rows = result.downloads.find(item => item.id === metric.download).rows
    assert.equal(rows.reduce((sum, row) => sum + row.Contribution, 0), metric.value)
    assert.ok(rows.every(row => row.SourceID && row.ClientGUID !== outside))
  }
  const [clients, services, activities] = result.sections
  assert.equal(clients.drilldown(clients.rows[0], 'Adults').rows.length, 2)
  assert.equal(services.drilldown({ Category: 'Pet Services' }, 'Clients').rows.length, 2)
  assert.equal(services.drilldown({ Category: 'Pet Services' }, 'Occurrences').rows.length, 4)
  assert.equal(activities.drilldown({ Measure: 'Calls' }, 'Value').rows.length, 3)
})
