import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import ts from 'typescript'
import { groupServiceDrilldown, scopeServiceDrilldown, summarizeServiceDrilldown } from './serviceDrilldownModel.ts'
import { serviceDrilldownDateBounds } from './serviceDrilldownDates.ts'

const row = (overrides = {}) => ({ id: 's1', recordId: 'SV-1', staff: 'Alex', program: 'DV Shelter', category: 'Housing', minutes: 60, date: '2026-12-01', clientName: 'Client', ...overrides })

test('Staff scope excludes colleagues, unauthorized programs, and duplicate records; missing identity fails closed', () => {
  const rows = [row(), row({ id: 'copy' }), row({ id: 's2', recordId: 'SV-2', staff: 'Sam' }), row({ id: 's3', recordId: 'SV-3', program: 'Other' })]
  assert.equal(scopeServiceDrilldown(rows, { staffName: ' alex ', canViewTeam: false, programs: ['DV Shelter'] }).length, 1)
  assert.deepEqual(scopeServiceDrilldown(rows, { staffName: '', canViewTeam: false, programs: ['DV Shelter'] }), [])
  assert.deepEqual(scopeServiceDrilldown(rows, { staffName: 'Alex', canViewTeam: true, programs: [] }), [])
})

test('Managers see all creators within authorized and selected programs', () => {
  const rows = [row(), row({ id: 's2', recordId: 'SV-2', staff: 'Sam' }), row({ id: 's3', recordId: 'SV-3', program: 'DV Outreach' }), row({ id: 's4', recordId: 'SV-4', program: 'Other' })]
  const scope = { staffName: 'Manager', canViewTeam: true, programs: ['DV Shelter', 'DV Outreach'] }
  assert.equal(scopeServiceDrilldown(rows, scope).length, 3)
  assert.deepEqual(scopeServiceDrilldown(rows, scope, 'dv outreach').map((item) => item.id), ['s3'])
})

test('Staff and category counts reconcile with fractional hours and preserve full service notes', () => {
  const notes = 'First line\nSecond line with details'
  const groups = groupServiceDrilldown([row({ notes }), row({ id: 's2', recordId: 'SV-2', staff: 'alex', minutes: 15 }), row({ id: 's3', recordId: 'SV-3', category: 'Advocacy', minutes: 30 }), row({ id: 's4', recordId: 'SV-4', staff: 'Sam', minutes: -20 })])
  assert.equal(groups.length, 2)
  assert.equal(groups[0].count, 3)
  assert.equal(groups[0].hours, 1.75)
  assert.equal(groups[0].categories.reduce((sum, category) => sum + category.count, 0), 3)
  assert.equal(groups[0].categories.find((category) => category.category === 'Housing').hours, 1.25)
  assert.equal(groups[0].categories.find((category) => category.category === 'Housing').rows[0].notes, notes)
  assert.equal(groups[1].hours, 0)
})

const dateRange = { startDate: '2026-12-01', endDate: '2026-12-31' }
function loaderHarness(extraServices = []) {
  const queries = [], cacheKeys = []
  const { from } = serviceDrilldownDateBounds(dateRange)
  const enrollment = { cmps_programenrollment1id: 'e1', cmps_recordid: 'PE-1', cmps_program: 125570000, cmps_servicestartdate: '2025-01-01', cmps_serviceenddate: '2026-11-30', _cmps_clientid_value: 'c1' }
  const service = { cmps_servicesid: 's1', cmps_recordid: 'SV-1', cmps_createdby: 'Alex', cmps_dateofservice: from, cmps_minutes: 45, cmps_servicecategory: 125570000, cmps_service: 125570000, cmps_additionalservicedetail: 125570009, cmps_additionalservicedetailother: 'Custom detail', cmps_wheredidyourefer: 125570000, cmps_funder: 125570000, cmps_servicenotes: 'Notes', _cmps_programenrollment_value: 'e1' }
  const mocks = {
    './impactMetrics': {
      readImpactRows: async (table, query) => {
        queries.push({ table, query })
        return table === 'cmps_programenrollment1s' ? [enrollment, { ...enrollment, cmps_programenrollment1id: 'unauthorized', cmps_program: 125570001 }] : [service, { ...service, cmps_servicesid: 'copy' }, { ...service, cmps_servicesid: 'other', cmps_recordid: 'SV-2', cmps_createdby: 'Sam' }, { ...service, cmps_servicesid: 'archived', cmps_recordid: 'SV-3', cmps_isarchived: 125570000 }, ...extraServices.map((overrides) => ({ ...service, ...overrides }))]
      },
      loadImpactClientDetails: async () => [{ id: 'c1', recordId: 'CP-1', name: 'Client Name' }],
    },
    './serviceDrilldownDates': { serviceDrilldownDateBounds },
    './impactLoadCache': { readSharedCachedImpact: (_cache, key, signal, load) => { cacheKeys.push(key); return load(signal) } },
    './archive': { excludeArchived: (filter) => `(${filter}) and cmps_isarchived ne 125570000` },
    './programEnrollment': { PROGRAM_ENROLLMENT_FIELDS: [{ field: 'cmps_program', options: ['DV Shelter', 'DV Outreach'] }] },
    './services': { SERVICE_CATEGORY_OPTIONS: ['Housing'], SERVICE_OPTIONS: ['Shelter'], SERVICE_ADDITIONAL_DETAIL_CHOICES: [{ value: 125570009, label: 'Other' }], FUNDER_OPTIONS: ['Grant'], WHERE_DID_YOU_REFER_OPTIONS: ['Housing destination'] },
    './serviceDrilldownModel': { scopeServiceDrilldown },
  }
  const source = readFileSync(new URL('./serviceDrilldown.ts', import.meta.url), 'utf8')
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2023 } }).outputText
  const exports = {}
  new Function('require', 'exports', compiled)((name) => { assert.ok(mocks[name], `Unexpected dependency ${name}`); return mocks[name] }, exports)
  return { load: exports.loadServiceDrilldown, queries, cacheKeys }
}

test('Loader applies program, service date and creator filters and includes ended enrollments', async () => {
  const { load, queries } = loaderHarness()
  const rows = await load({ staffName: 'Alex', canViewTeam: false, programs: ['DV Shelter'] }, dateRange, new AbortController().signal)
  assert.equal(rows.length, 1)
  assert.equal(rows[0].clientRecordId, 'CP-1')
  assert.equal(rows[0].clientName, 'Client Name')
  assert.equal(rows[0].programEndDate, '2026-11-30')
  assert.equal(rows[0].enrollmentRecordId, 'PE-1')
  assert.equal(rows[0].serviceDetail, 'Custom detail')
  assert.equal(rows[0].funder, 'Grant')
  assert.equal(rows[0].referralDestination, 'Housing destination')
  assert.equal(rows[0].minutes, 45)
  assert.match(queries[0].query.$filter, /cmps_program eq 125570000/)
  assert.doesNotMatch(queries[0].query.$filter, /cmps_serviceenddate eq null/)
  assert.match(queries[1].query.$filter, /cmps_createdby eq 'Alex'/)
  const { from, toExclusive } = serviceDrilldownDateBounds(dateRange)
  assert.ok(queries[1].query.$filter.includes(`cmps_dateofservice ge ${from}`))
  assert.ok(queries[1].query.$filter.includes(`cmps_dateofservice lt ${toExclusive}`))
  assert.doesNotMatch(queries[1].query.$filter, /unauthorized/)
})

test('Distinct client totals deduplicate across enrollments, categories, staff and mixed-case IDs', () => {
  const rows = [
    row({ clientId: '{CLIENT-A}', enrollmentId: 'e1' }),
    row({ id: 's2', recordId: 'SV-2', clientId: 'client-a', enrollmentId: 'e2' }),
    row({ id: 's3', recordId: 'SV-3', clientId: 'client-a', category: 'Advocacy' }),
    row({ id: 's4', recordId: 'SV-4', clientId: 'client-b', staff: 'Sam' }),
    row({ id: 's5', recordId: 'SV-5', clientId: 'client-a', staff: 'Sam' }),
    row({ id: 's6', recordId: 'SV-6', clientId: '', staff: '' }),
  ]
  const total = summarizeServiceDrilldown(rows), groups = groupServiceDrilldown(rows)
  assert.equal(total.count, 6)
  assert.equal(total.hours, 6)
  assert.equal(total.clients, 2)
  assert.equal(total.categories.find((category) => category.category === 'Housing').clients, 2)
  assert.equal(total.categories.find((category) => category.category === 'Advocacy').clients, 1)
  assert.equal(groups.find((group) => group.staff === 'Alex').clients, 1)
  assert.equal(groups.find((group) => group.staff === 'Sam').clients, 2)
  assert.equal(groups.at(-1).clients, 0)
  assert.deepEqual(summarizeServiceDrilldown([]), { count: 0, hours: 0, clients: 0, categories: [] })
})

test('Staff not recorded sorts last even after staff names beginning with Z', () => {
  const groups = groupServiceDrilldown([row({ staff: ' ' }), row({ id: 's2', staff: 'Zoe' }), row({ id: 's3', staff: 'Alex' }), row({ id: 's4', staff: '' })])
  assert.deepEqual(groups.map((group) => group.staff), ['Alex', 'Zoe', 'Staff not recorded'])
  assert.equal(groups.at(-1).count, 2)
})

test('Category summaries follow the selected program scope and do not sum overlapping client counts', () => {
  const rows = [row({ clientId: 'c1' }), row({ id: 's2', recordId: 'SV-2', clientId: 'c1', program: 'DV Outreach', category: 'Advocacy' }), row({ id: 's3', recordId: 'SV-3', clientId: 'c2', program: 'Other' })]
  const scope = { staffName: 'Alex', canViewTeam: true, programs: ['DV Shelter', 'DV Outreach'] }
  assert.equal(summarizeServiceDrilldown(scopeServiceDrilldown(rows, scope)).clients, 1)
  const selected = summarizeServiceDrilldown(scopeServiceDrilldown(rows, scope, 'DV Outreach'))
  assert.equal(selected.count, 1)
  assert.deepEqual(selected.categories.map((category) => category.category), ['Advocacy'])
})

test('Team loader includes colleagues, keeps program restriction, and no-access scope makes no reads', async () => {
  const { load, queries } = loaderHarness()
  const signal = new AbortController().signal
  assert.deepEqual(await load({ staffName: 'Manager', canViewTeam: true, programs: [] }, dateRange, signal), [])
  assert.equal(queries.length, 0)
  const rows = await load({ staffName: 'Manager', canViewTeam: true, programs: ['DV Shelter'] }, dateRange, signal)
  assert.deepEqual(rows.map((item) => item.staff), ['Alex', 'Sam'])
  assert.doesNotMatch(queries[1].query.$filter, /cmps_createdby eq/)
  assert.match(queries[1].query.$filter, /_cmps_programenrollment_value eq e1/)
})

test('Custom dates include the entire end day and exclude services outside either endpoint', async () => {
  const { load, queries, cacheKeys } = loaderHarness([
    { cmps_servicesid: 'end', cmps_recordid: 'SV-END', cmps_dateofservice: '2026-12-31T23:59:59Z' },
    { cmps_servicesid: 'before', cmps_recordid: 'SV-BEFORE', cmps_dateofservice: '2026-11-30' },
    { cmps_servicesid: 'after', cmps_recordid: 'SV-AFTER', cmps_dateofservice: '2027-01-01' },
  ])
  const scope = { staffName: 'Alex', canViewTeam: false, programs: ['DV Shelter'] }, signal = new AbortController().signal
  assert.deepEqual((await load(scope, dateRange, signal)).map((row) => row.id), ['copy', 'end'])
  assert.match(queries[1].query.$filter, /cmps_dateofservice ge 2026-12-01 and cmps_dateofservice lt 2027-01-01/)
  assert.deepEqual((await load(scope, { startDate: '2026-12-31', endDate: '2026-12-31' }, signal)).map((row) => row.id), ['end'])
  assert.notEqual(cacheKeys[0], cacheKeys[1], 'date changes must not reuse the previous range cache')
})

test('Invalid custom dates reject before any Dataverse reads or cache access', async () => {
  const { load, queries, cacheKeys } = loaderHarness()
  const scope = { staffName: 'Alex', canViewTeam: false, programs: ['DV Shelter'] }
  for (const range of [{ startDate: '', endDate: '' }, { startDate: '2026-02-30', endDate: '2026-03-01' }, { startDate: '2026-12-31', endDate: '2026-12-01' }]) {
    await assert.rejects(load(scope, range, new AbortController().signal))
  }
  assert.equal(queries.length, 0)
  assert.equal(cacheKeys.length, 0)
})
