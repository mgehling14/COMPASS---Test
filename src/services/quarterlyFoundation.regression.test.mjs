import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import vm from 'node:vm'
import ts from 'typescript'

function loader(dependencies = {}) {
  const cache = new Map()
  function load(file) {
    if (cache.has(file)) return cache.get(file)
    const text = readFileSync(new URL(file + '.ts', import.meta.url), 'utf8').replaceAll('import.meta.env', '({})')
    const module = { exports: {} }; cache.set(file, module.exports)
    vm.runInNewContext(ts.transpileModule(text, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, {
      module, exports: module.exports, Date, Map, Set, WeakMap, URL, AbortController,
      require(name) {
        if (Object.hasOwn(dependencies, name)) return dependencies[name]
        if (name.startsWith('.')) return load('./' + path.join(path.dirname(file), name))
        throw new Error('Unexpected dependency ' + name)
      },
    })
    return module.exports
  }
  return load
}

const load = loader()
const plan = load('./reporting/quarterlyPlan')
const shared = load('./reporting/quarterlyShared')
const { getQuarterlyReadPlan } = loader({ './reportDataverse': {} })('./reporting/quarterlyRead')
const { DEFAULT_REPORT_MAPPINGS } = load('./reporting/reportMappings')
const catalog = JSON.parse(readFileSync(new URL('./reporting/legacyReportCatalog.json', import.meta.url), 'utf8'))
const guid = (id) => `abcdef01-abcd-aaaa-8888-${String(id).padStart(12, '0')}`
const plain = (object) => JSON.parse(JSON.stringify(object))

test('quarter calendars use exact fiscal selections and ending-year boundaries', () => {
  const p = (family, q) => plain(plan.quarterlyPeriod(family, 2027, q))
  assert.deepEqual([p('des-dv', 'Q1').start, p('des-dv', 'Q1').end], ['2026-10-01', '2026-12-31'])
  assert.deepEqual([p('voca', 4).start, p('voca', 4).end], ['2027-07-01', '2027-09-30'])
  assert.deepEqual([p('program-metrics', 'Q1').start, p('program-metrics', 'Q1').end], ['2026-07-01', '2026-09-30'])
  assert.equal(p('program-metrics', 'Q2').yearStart, '2026-07-01')
  assert.equal(p('program-metrics', 'Q2').start, '2026-10-01')
  for (const [fy, q] of [[[2027], 'Q1'], [2027.5, 'Q1'], ['2027x', 'Q1'], [2027, 'Q01'], [2027, 0], [2027, 5], [2027, true]]) {
    assert.throws(() => plan.quarterlyPeriod('des-dv', fy, q), /four-digit fiscal year/)
  }
  assert.equal(shared.inPeriod('2026-10-01', '2026-10-01', '2026-12-31'), true)
  assert.equal(shared.inPeriod('2026-12-31', '2026-10-01', '2026-12-31'), true)
  assert.equal(shared.inPeriod('2026-09-30', '2026-10-01', '2026-12-31'), false)
  assert.equal(shared.inPeriod('2026-11-31', '2026-10-01', '2026-12-31'), false)
})

test('quarter controls cover five families and both VOCA source reports without modifying the catalog', () => {
  const converted = catalog.reports.filter(plan.quarterlyFamily)
  assert.equal(new Set(converted.map(plan.quarterlyFamily)).size, 5)
  assert.equal(converted.filter((e) => plan.quarterlyFamily(e) === 'voca').length, 2)
  for (const report of converted) {
    const before = JSON.stringify(report)
    const { parameters } = plan.prepareQuarterlyReport(report)
    const names = Array.from(parameters, (entry) => entry.name)
    if (plan.quarterlyFamily(report) === 'program-metrics') {
      assert.deepEqual(names, ['Fiscal_Year', 'Quarter', 'Program_Name'])
      assert.deepEqual(Array.from(parameters.at(-1).values, ({ value }) => value).sort(),
        ['Autumn House', 'Autumn House Transitional', 'CAAFA Shelter', 'DV Outreach', 'DVSTOP', 'Faith House', 'Faith House Transitional', 'REACH Center'])
    } else assert.deepEqual(names, ['Fiscal_Year', 'Quarter'])
    assert.equal(JSON.stringify(report), before)
  }
})

test('read plans keep prior history needed by C, FY/YTD scope for F and metrics, and quarter-ended VOCA forms', () => {
  const read = (family) => getQuarterlyReadPlan(family, plan.quarterlyPeriod(family, 2027, 2))
  assert.equal(read('des-dv').dateScopes.Services.from, '2026-10-01')
  assert.equal(read('des-sv').dateScopes.Services.from, undefined)
  assert.equal(read('des-sv').dateScopes.ProgramEnrollment, undefined)
  assert.equal(read('program-metrics').dateScopes.BedEnrollment.from, '2026-07-01')
  assert.equal(read('program-metrics').dateScopes.Event.toExclusive, '2027-01-01')
  assert.equal(read('voca').dateScopes.Services.from, '2027-01-01')
  assert.equal(read('voca').dateScopes.VOCAForm.from, undefined)
  assert.equal(read('voca').dateScopes.VOCAForm.toExclusive, '2027-04-01')
  assert.equal(read('sage').required.VOCAForm, undefined)
  assert.ok(read('voca').optionalFields.Client_Profile.includes('NameDataQuality'))
  assert.equal(read('sage').required.Event, undefined)
  assert.ok(read('des-dv').optionalFields.Event.includes('TotalAttendance'))
})

const enrollment = (id, program, type = '') => ({ RecordID: guid(id), Program: program, ProjectType: type, Funder: 'Other' })
const client = (id, DOB = '') => ({ DOCUMENT_ID: `{${guid(id).toUpperCase()}}`, DOB })
const document = (source, cp) => ({ RecordId: guid(source), ParentId: guid(cp) })
const link = (source, pe) => ({ LinkFromId: guid(source), LinkToId: guid(pe) })
const input = (tables) => ({
  family: 'des-sv', period: plan.quarterlyPeriod('des-sv', 2027, 1), program: '', asOf: '2027-01-01',
  snapshot: { tables, unavailable: {}, displayIds: { [guid(1)]: 'CP-1', [guid(10)]: 'PE-10', [guid(21)]: 'SV-21' }, warnings: [] },
})

test('programs stay project-aware; age and provenance use verified parents and explicit dates', () => {
  const en = enrollment(10, 'faith house', 'Transitional Housing')
  const service = { recordid: `{${guid(21).toUpperCase()}}`, DateofService: '2026-10-17', Funder: 'VOCA' }
  const fixture = input({
    Client_Profile: [client(1, '2008-10-17'), client(2)], ProgramEnrollment: [en, enrollment(11, 'DV Outreach')],
    documents: [document(10, 1), document(11, 999), document(23, 2)],
    Links: [link(21, 10), link(22, 11), link(23, 10)],
  })
  const context = shared.buildQuarterlyContext(fixture)
  assert.equal(context.enrollmentClients.get(guid(10)), guid(1))
  assert.equal(context.sourceEnrollments.get(guid(21)), guid(10))
  assert.equal(context.sourceEnrollments.has(guid(22)), false)
  assert.equal(context.sourceEnrollments.has(guid(23)), false)
  assert.equal(context.sourceClients.has(guid(23)), false)
  assert.equal(shared.programName(en), 'Faith House Transitional')
  assert.equal(shared.programName({ Program: 'CAAFA Outreach' }), 'DV Outreach')
  assert.equal(shared.programName({ Program: 'CAAFA Outreach Phone Log Call' }), 'DV Outreach')
  assert.equal(shared.programName({ Program: 'Faith House' }), 'Faith House')
  assert.equal(shared.rowId({ RecordID: 'PE-10' }), '')
  assert.deepEqual(plain(shared.ageAt(client(1, '2008-10-17'), en, '2026-10-16')), { age: 17, group: 'Child' })
  assert.deepEqual(plain(shared.ageAt(client(1, '2008-10-17'), en, '2026-10-17')), { age: 18, group: 'Adult' })
  assert.deepEqual(plain(shared.ageAt(client(2, '2008-02-30'), { ClientType: 'Child' }, '2026-10-17')), { age: null, group: 'Child' })
  const audit = shared.sourceRecord(fixture, service, 'Services', 'Receiving', 1)
  assert.deepEqual([audit.Program, audit.ClientRecordID, audit.EnrollmentRecordID, audit.SourceRecordID, audit.QualifyingDate, audit.EnrollmentFunder, audit.ServiceFunder],
    ['Faith House Transitional', 'CP-1', 'PE-10', 'SV-21', '2026-10-17', 'Other', 'VOCA'])
})

test('REACH calls count each Helpline record and one Phone encounter across services and enrollments', () => {
  const service = (id, Time, MeetingMode = 'Phone', DateofService = '2026-10-01') => ({ RecordID: guid(id), DateofService, Time, MeetingMode })
  const helpline = (id, TimeOfContact, Program = 'SV Helpline') => ({ RecordID: guid(id), DateOfContact: '2026-10-01', TimeOfContact, Program })
  const tables = {
    Client_Profile: [client(1), client(2)], ProgramEnrollment: [enrollment(10, 'REACH Center'), enrollment(11, 'REACH Center'), enrollment(12, 'REACH Center')],
    documents: [document(10, 1), document(11, 1), document(12, 2), document(41, 1)],
    Links: [link(21, 10), link(22, 11), link(23, 10), link(24, 11), link(25, 12), link(26, 10), link(27, 10), link(28, 10)],
    Helpline: [helpline(41, '09:30'), helpline(42, ''), helpline(43, '', 'DV Outreach')],
    Services: [service(21, '09:30'), service(22, '09:30:00'), service(23, '2026-10-01T10:30:00+01:00'), service(24, '09:30:01'),
      service(25, '09:30'), service(26, '', 'In Person'), service(27, '', 'Phone', '2026-09-30'), service(28, '09:30', 'Phone', '2027-01-01')],
  }
  const result = shared.calculateReachCalls(input(tables))
  assert.equal(result.unavailable, undefined)
  assert.equal(result.rows.reduce((n, row) => n + row.Contribution, 0), 5)
  const members = result.rows.filter((row) => /SV-21/.test(row.EncounterMemberIDs ?? ''))
  assert.equal(members.length, 3)
  assert.equal(members.filter((row) => row.Contribution === 1).length, 1)
  assert.equal(members.every((row) => row.PossibleCrossSourceOverlap === 'Yes'), true)
  assert.match(result.warnings[0], /potential|possible/i)
  tables.Services.push(service(27, '25:99'))
  assert.match(shared.calculateReachCalls(input(tables)).unavailable, /lack a valid time/)
  assert.match(shared.calculateReachCalls(input({ ...tables, Services: [], Helpline: [] })).warnings.join(' '), /^$/)
  const missingHelpline = { ...tables }
  delete missingHelpline.Helpline
  assert.match(shared.calculateReachCalls(input(missingHelpline)).unavailable, /Helpline was not read/)
})

function readerHarness(withDirectLookup) {
  const calls = [], names = ['Client_Profile', 'ProgramEnrollment', 'Services', 'VOCAForm']
  const attribute = (LogicalName, AttributeType = 'String') => ({ LogicalName, AttributeType })
  const attributes = {
    Client_Profile: [attribute('cmps_excludefromreports', 'Picklist'), attribute('cmps_lastname')],
    ProgramEnrollment: [attribute('cmps_program'), attribute('cmps_clientid', 'Lookup')],
    Services: [attribute('cmps_programenrollment', 'Lookup'), attribute('cmps_dateofservice', 'DateTime'), attribute('cmps_time', 'DateTime')],
    VOCAForm: [attribute('cmps_peid', 'Lookup'), ...(withDirectLookup ? [attribute('cmps_cpid', 'Lookup')] : [])],
  }
  const schemas = Object.fromEntries(names.map((name) => [DEFAULT_REPORT_MAPPINGS[name].alias, {
    LogicalName: name.toLowerCase(), PrimaryIdAttribute: 'rowid',
    Attributes: [attribute('cmps_recordid'), attribute('cmps_isarchived', 'Picklist'), ...attributes[name]],
  }]))
  const source = (id, fields = {}) => ({ rowid: guid(id), cmps_recordid: `ID-${id}`, cmps_isarchived: 125570001, ...fields })
  const rows = {
    Client_Profile: [source(1), source(2)],
    ProgramEnrollment: [source(10, { _cmps_clientid_value: guid(1), cmps_program: 'REACH Center' })],
    Services: [source(21, { _cmps_programenrollment_value: guid(10), cmps_dateofservice: '2026-10-01T00:00:00Z', cmps_time: '2026-10-01T09:30:00Z' })],
    VOCAForm: withDirectLookup ? [
      source(31, { _cmps_peid_value: guid(10) }), source(32, { _cmps_peid_value: guid(10), _cmps_cpid_value: guid(1) }),
      source(33, { _cmps_peid_value: guid(10), _cmps_cpid_value: guid(2) }), source(34, { _cmps_cpid_value: guid(2) }),
    ] : [source(31, { _cmps_peid_value: guid(10) })],
  }
  const api = loader({
    '@microsoft/power-apps/data': { getClient: () => ({ executeAsync: async ({ connectorOperation: { parameters: query } }) => {
      calls.push(query)
      const { entityName, $filter } = query
      let value
      if (entityName === 'EntityDefinitions') value = [schemas[$filter.match(/'([^']+)'/)[1]]]
      else if (entityName.includes('LookupAttributeMetadata')) {
        const LogicalName = $filter.match(/'([^']+)'/)[1]
        value = [{ LogicalName, Targets: [['cmps_clientid', 'cmps_cpid'].includes(LogicalName) ? 'client_profile' : 'programenrollment'] }]
      } else if (entityName.includes('PicklistAttributeMetadata')) value = []
      else value = rows[names.find((name) => DEFAULT_REPORT_MAPPINGS[name].alias === entityName)]
      return { success: true, data: { value } }
    } }) },
    '../../../.power/schemas/appschemas/dataSourcesInfo': { dataSourcesInfo: {} },
    '../auth': { getAuthToken: () => '' },
    '../dataverseRecordPages': { readDataverseRecordPages: async (_host, _table, query, _runtime, request) => (await request(query)).value },
  })('./reporting/reportDataverse')
  const run = () => api.loadReportSnapshot({
    Services: ['RecordID', 'DateofService', 'Time'], VOCAForm: ['RecordID'],
  }, DEFAULT_REPORT_MAPPINGS, new AbortController().signal, () => {}, {}, { VOCAForm: ['SpecialClassification'] })
  return { calls, run }
}

test('Dataverse preserves explicit time, retains Enrollment-only VOCA Forms and isolates missing optional demographics', async () => {
  const { calls, run } = readerHarness(false)
  const snapshot = await run()
  assert.equal(snapshot.unavailable.Services, undefined)
  assert.equal(snapshot.unavailable.VOCAForm, undefined)
  assert.equal(snapshot.tables.Services[0].DateofService, '2026-10-01')
  assert.equal(snapshot.tables.Services[0].Time, '2026-10-01T09:30:00Z')
  assert.equal(snapshot.tables.VOCAForm[0].RecordID, guid(31))
  assert.equal(snapshot.tables.documents.find((row) => row.RecordId === guid(31)).ParentId, guid(1))
  assert.equal(snapshot.tables.Links.find((row) => row.LinkFromId === guid(31)).LinkToId, guid(10))
  assert.match(snapshot.unavailableFields['VOCAForm.SpecialClassification'], /current metadata/)
  assert.doesNotMatch(calls.find((query) => query.entityName === DEFAULT_REPORT_MAPPINGS.VOCAForm.alias).$select, /cmps_cpid/)
})

test('Dataverse keeps matching and direct-only historical VOCA Forms and rejects conflicting valid parents', async () => {
  const snapshot = await readerHarness(true).run()
  assert.equal(snapshot.unavailable.VOCAForm, undefined)
  assert.deepEqual(Array.from(snapshot.tables.VOCAForm, (row) => row.RecordID), [guid(31), guid(32), guid(34)])
  assert.equal(snapshot.tables.documents.find((row) => row.RecordId === guid(34)).ParentId, guid(2))
  assert.equal(snapshot.tables.Links.some((row) => row.LinkFromId === guid(33)), false)
  assert.ok(snapshot.warnings.some((warning) => /direct Client Profile differs/.test(warning)))
})

test('REACH quarterly calls retain October 31 Helpline, reject November 1 Helpline, and retain November phone services',()=>{
 const tables={Client_Profile:[client(1)],ProgramEnrollment:[enrollment(10,'REACH Center')],documents:[document(10,1)],Links:[link(21,10)],Helpline:[{RecordID:guid(41),Program:'REACH Center',DateOfContact:'2026-10-31'},{RecordID:guid(42),Program:'REACH Center',DateOfContact:'2026-11-01'}],Services:[{RecordID:guid(21),DateofService:'2026-11-01',MeetingMode:'Phone',Time:'10:00'}]}
 const result=shared.calculateReachCalls(input(tables),'2026-12-31')
 assert.equal(result.unavailable,undefined);assert.equal(result.rows.reduce((n,row)=>n+row.Contribution,0),2)
 assert.equal(result.rows.filter(row=>row.CountKey?.startsWith('Helpline|')).length,1)
})
