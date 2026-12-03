import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import test from 'node:test'
import { performance } from 'node:perf_hooks'
import ts from 'typescript'

function loader(dependencies = {}) {
  const cache = new Map()
  function load(name) {
    if (cache.has(name)) return cache.get(name)
    const source = readFileSync(name === 'reportDataverse' && process.env.REPORT_READER_SOURCE ? process.env.REPORT_READER_SOURCE : new URL('./reporting/' + name + '.ts', import.meta.url), 'utf8').replaceAll('import.meta.env', '({})')
    const module = { exports: {} }; cache.set(name, module.exports)
    vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText, {
      module, exports: module.exports, Date, Map, Set, WeakMap, URL, URLSearchParams, AbortController,
      window: { location: { hostname: 'powerapps.example' } },
      require(key) { if (key in dependencies) return dependencies[key]; if (key.startsWith('./')) return load(path.basename(key)); throw Error(key) },
    })
    return module.exports
  }
  return load
}
const { DEFAULT_REPORT_MAPPINGS } = loader()('reportMappings')
const guid = n => '00000000-0000-0000-0000-' + String(n).padStart(12, '0')
const plain = value => JSON.parse(JSON.stringify(value))

function harness({ acceptsProgram, navigation = 'cmps_Enrollment', parentDelay = 0, serviceRows = 0, latency = 0, denyChoice = '', abortAt = 0, controller = new AbortController() } = {}) {
  const mappings = structuredClone(DEFAULT_REPORT_MAPPINGS)
  const names = ['Client_Profile', 'ProgramEnrollment', 'Services', 'Helpline', 'Event']
  const schemas = {}, required = {}, optionalFields = {}, calls = [], events = [], progress = []
  let active = 0, peak = 0
  for (const name of names) {
    const mapping = mappings[name]
    optionalFields[name] = Array.from({ length: 4 }, (_, i) => `Measure${i}`)
    for (const field of optionalFields[name]) mapping.fields[field] = `cmps_${field.toLowerCase()}`
    required[name] = name === 'Client_Profile' ? ['document_id'] : ['RecordID', ...(name === 'ProgramEnrollment' ? ['Program'] : [])]
    schemas[mapping.alias] = {
      LogicalName: 'logical_' + name.toLowerCase(), PrimaryIdAttribute: 'id_' + name.toLowerCase(),
      Attributes: [
        { LogicalName: 'cmps_recordid', AttributeType: 'String' },
        ...(name === 'Client_Profile' ? [{LogicalName:'cmps_lastname',AttributeType:'String'}] : []),
        ...['cmps_isarchived', ...(name === 'Client_Profile' ? ['cmps_excludefromreports'] : []), ...(name === 'ProgramEnrollment' ? ['cmps_program'] : []), ...optionalFields[name].map(field => mapping.fields[field])].map(LogicalName => ({ LogicalName, AttributeType: 'Picklist' })),
        ...['clientLookup', 'enrollmentLookup', 'householdLookup'].filter(key => mapping[key]).map(key => ({ LogicalName: mapping[key], AttributeType: 'Lookup' })),
      ],
    }
  }
  const row = (name, n, more = {}) => ({ [schemas[mappings[name].alias].PrimaryIdAttribute]: guid(n), cmps_recordid: `ID-${n}`, cmps_isarchived: 125570001, ...Object.fromEntries(optionalFields[name].map(field => [mappings[name].fields[field], 100])), ...more })
  const rows = {
    Client_Profile: [row('Client_Profile', 1, { cmps_excludefromreports: 125570001 }), row('Client_Profile', 2, { cmps_excludefromreports: 125570000 })],
    ProgramEnrollment: [row('ProgramEnrollment', 11, { cmps_program: 100, [`_${mappings.ProgramEnrollment.clientLookup}_value`]: guid(1) }), row('ProgramEnrollment', 12, { cmps_program: 100, [`_${mappings.ProgramEnrollment.clientLookup}_value`]: guid(2) })],
    Services: [row('Services', 21, { [`_${mappings.Services.enrollmentLookup}_value`]: guid(11) }), row('Services', 22, { [`_${mappings.Services.enrollmentLookup}_value`]: guid(12) })],
    Helpline: [row('Helpline', 31, { [`_${mappings.Helpline.clientLookup}_value`]: guid(1) })],
    Event: [row('Event', 41)],
  }
  for (let i = 0; i < serviceRows; i++) {
    rows.Services.push(row('Services', 1000 + i, { [`_${mappings.Services.enrollmentLookup}_value`]: guid(11) }))
  }
  const api = loader({
    '@microsoft/power-apps/data': { getClient: () => ({ executeAsync: async ({ connectorOperation: { parameters: p } }) => {
      calls.push(p); active++; peak = Math.max(peak, active)
      if (latency) await new Promise(resolve => setTimeout(resolve, latency))
      active--
      if (abortAt && calls.length >= abortAt) controller.abort()
      if (p.entityName === 'EntityDefinitions') return { success: true, data: { value: [schemas[p.$filter.match(/'([^']+)'/)[1]]] } }
      if (p.entityName.endsWith('/ManyToOneRelationships')) return { success: true, data: { value: [{ ReferencingEntityNavigationPropertyName: navigation }] } }
      if (p.entityName.includes('LookupAttributeMetadata')) {
        const name = names.find(name => p.entityName.includes(`LogicalName='${schemas[mappings[name].alias].LogicalName}'`))
        const field = p.$filter.match(/'([^']+)'/)[1]
        const parent = field === mappings[name].clientLookup ? 'Client_Profile' : field === mappings[name].householdLookup ? 'Household' : 'ProgramEnrollment'
        return { success: true, data: { value: [{ LogicalName: field, Targets: [schemas[mappings[parent].alias].LogicalName] }] } }
      }
      if (p.entityName.includes('PicklistAttributeMetadata')) {
        if (denyChoice && p.$filter.includes(`'${denyChoice}'`)) return { success: false, error: 'Choice access denied' }
        return { success: true, data: { value: [...p.$filter.matchAll(/LogicalName eq '([^']+)'/g)].map(([, LogicalName]) => ({ LogicalName, OptionSet: { Options: [{ Value: 100, Label: { UserLocalizedLabel: { Label: LogicalName === 'cmps_program' ? 'DV Outreach' : 'Verified choice' } } }] } })) } }
      }
      const name = names.find(name => mappings[name].alias === p.entityName)
      if (parentDelay && name === 'Client_Profile') await new Promise(resolve => setTimeout(resolve, parentDelay))
      events.push(name)
      return { success: true, data: { value: rows[name] } }
    } }) },
    '../../../.power/schemas/appschemas/dataSourcesInfo': { dataSourcesInfo: {} }, '../auth': { getAuthToken: () => '' },
    '../dataverseRecordPages': { readDataverseRecordPages: async (_org, _alias, query, _runtime, request) => (await request(query)).value },
  })('reportDataverse')
  return { calls, events, progress, get peak() { return peak }, run: () => api.loadReportSnapshot(required, mappings, controller.signal, (message, percent) => progress.push({ message, percent }), {}, optionalFields, acceptsProgram) }
}

test('reader keeps eligible rows, decoded optional choices, and verified parent ordering', async () => {
  const h = harness({ latency: 1 }), snapshot = await h.run()
  assert.equal(snapshot.tables.Client_Profile.length, 1)
  assert.equal(snapshot.tables.ProgramEnrollment.length, 1)
  assert.equal(snapshot.tables.Services.length, 1)
  assert.equal(snapshot.tables.Services[0].Measure0, 'Verified choice')
  assert.equal(snapshot.tables.documents.find(row => row.RecordId === guid(11)).ParentId, guid(1))
  assert.equal(snapshot.tables.Links.find(row => row.LinkFromId === guid(21)).LinkToId, guid(11))
  assert.equal(h.calls.filter(call => call.entityName === 'EntityDefinitions').length, 5, 'one schema read per table in this snapshot')
  assert.equal(h.calls.find(call => call.entityName === DEFAULT_REPORT_MAPPINGS.Client_Profile.alias).prefer, 'odata.maxpagesize=5000')
  assert.equal(h.calls.length, 18, 'each table decodes required and optional choices in one metadata request')
  assert.ok(h.peak > 1 && h.peak <= 4, 'independent child requests overlap with a bounded connector load')
  const percentages = h.progress.map(entry => entry.percent).filter(value => value !== undefined)
  assert.deepEqual(percentages, [0, 17, 34, 51, 68, 85])
})

test('faster child responses wait for parent eligibility before producing any result', async () => {
  const h = harness({ latency: 1, parentDelay: 25 })
  const snapshot = await h.run()
  assert.ok(h.events.indexOf('Services') < h.events.indexOf('Client_Profile'))
  assert.equal(snapshot.tables.Services.length, 1)
  assert.equal(snapshot.tables.Services[0].RecordID, guid(21))
  assert.equal(snapshot.tables.ProgramEnrollment.length, 1)
})

test('program scope uses verified choice codes and relationship navigation, with unlinked records retained', async () => {
  for (const [navigation, filterExpected] of [['cmps_Enrollment', true], ['invalid/path', false]]) {
    const h = harness({ navigation, acceptsProgram: label => label === 'CAAFA Outreach' })
    await h.run()
    const services = h.calls.find(call => call.entityName === DEFAULT_REPORT_MAPPINGS.Services.alias)
    assert.equal(services.$filter.includes('cmps_Enrollment/cmps_program eq 100'), filterExpected)
    if (filterExpected) assert.match(services.$filter, /_cmps_programenrollment_value eq null/)
  }
})

test('one optional choice failure preserves other fields and the established cohort', async () => {
  const snapshot = await harness({ denyChoice: 'cmps_measure1' }).run()
  assert.equal(snapshot.tables.Services.length, 1)
  assert.equal(snapshot.tables.Services[0].Measure0, 'Verified choice')
  assert.equal(snapshot.tables.Services[0].Measure1, undefined)
  assert.match(snapshot.unavailableFields['Services.Measure1'], /Choice access denied/)
})

test('archive and exclusion filters do not fetch unused display-choice metadata', async () => {
  const h = harness({ denyChoice: 'cmps_isarchived' }), snapshot = await h.run()
  assert.equal(snapshot.tables.Client_Profile.length, 1)
  assert.equal(snapshot.tables.Services.length, 1)
  for (const call of h.calls.filter(call => call.entityName.includes('PicklistAttributeMetadata'))) {
    assert.doesNotMatch(call.$filter, /cmps_isarchived|cmps_excludefromreports/)
  }
})

test('required choice metadata failure still makes its source unavailable', async () => {
  const snapshot = await harness({ denyChoice: 'cmps_program' }).run()
  assert.match(snapshot.unavailable.ProgramEnrollment, /Choice access denied/)
  assert.match(snapshot.unavailable.Services, /Cannot verify linked ProgramEnrollment/)
  assert.equal(snapshot.tables.Event.length, 1)
})

test('abort rejects the whole snapshot rather than returning a partial report', async () => {
  for (const abortAt of [7, 14]) await assert.rejects(harness({ abortAt, latency: 1 }).run(), { name: 'AbortError' })
})

test('metadata reuse is scoped to one snapshot and never reuses report records across runs', async () => {
  const h = harness()
  const first = await h.run(), second = await h.run()
  assert.deepEqual(plain(first), plain(second))
  assert.equal(h.calls.filter(call => call.entityName === 'EntityDefinitions').length, 10)
  assert.equal(h.events.filter(name => name === 'Services').length, 2)
})

if (process.env.REPORT_READER_BENCHMARK) test('repeatable connector-latency benchmark', async () => {
  const samples = [], counts = [], peaks = [], kinds = []
  for (let i = 0; i < 5; i++) {
    const serviceRows = Number(process.env.REPORT_READER_SERVICE_ROWS || 0)
    const h = harness({ latency: 10, serviceRows }), start = performance.now()
    const snapshot = await h.run()
    assert.equal(snapshot.tables.Services.length, 1 + serviceRows)
    samples.push(performance.now() - start); counts.push(h.calls.length); peaks.push(h.peak)
    kinds.push({ schemas: h.calls.filter(call => call.entityName === 'EntityDefinitions').length, choices: h.calls.filter(call => call.entityName.includes('PicklistAttributeMetadata')).length, lookups: h.calls.filter(call => call.entityName.includes('LookupAttributeMetadata')).length, data: h.events.length })
  }
  const sorted = samples.toSorted((a, b) => a - b), median = sorted[2], deviations = samples.map(value => Math.abs(value - median)).sort((a, b) => a - b)
  console.log(JSON.stringify({ samplesMs: samples.map(value => +value.toFixed(2)), minMs: +sorted[0].toFixed(2), maxMs: +sorted.at(-1).toFixed(2), medianMs: +median.toFixed(2), madMs: +deviations[2].toFixed(2), requests: counts, peakRequests: peaks, requestKinds: kinds[0] }))
})
