import * as reportEligibility from './reporting/reportEligibility.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import ts from 'typescript'
import * as model from './programImpactModel.ts'
import { summarizeProgramImpact, programBedMetrics, programImpactSessions, programImpactAge } from './programImpactModel.ts'
import * as callMath from './impactCallMath.ts'

const service = (overrides = {}) => ({ id: 's1', recordId: 'SV-1', clientId: 'c1', clientRecordId: 'CP-1', clientName: 'Example', program: 'REACH Center', enrollmentId: 'e1', enrollmentRecordId: 'PE-1', date: '2026-11-30', category: 'Emotional Wellness & Healing', service: 'Support Groups', serviceDetail: 'RISE', minutes: 60, ...overrides })
const client = (overrides = {}) => ({ id: 'c1', recordId: 'CP-1', name: 'Example', dob: '2000-01-01', races: ['White', 'Asian'], ethnicity: 'Unknown/Not Reported', gender: 'Female', classifications: ['Homeless', 'LGBTQ'], ...overrides })
const bed = (overrides = {}) => ({ id: 'b1', recordId: 'BE-1', clientId: 'c1', program: 'Autumn House', checkIn: '2026-01-01', checkOut: '2026-01-05', ...overrides })
const data = (overrides = {}) => ({ program: 'REACH Center', from: '2026-11-01', toExclusive: '2026-12-01', today: '2026-12-01', clients: [client()], services: [service()], calls: [], beds: [], ...overrides })

test('Served-client totals deduplicate clients across services and exclude clients without a service', () => {
  const result = summarizeProgramImpact(data({ services: [service(), service({ id: 's2', recordId: 'SV-2', enrollmentId: 'e2' }), service()], clients: [client(), client(), client({ id: 'c2' })] }))
  assert.equal(result.clients.length, 1)
  assert.equal(result.services.length, 2)
  assert.equal(result.totalHours, 2)
  const race = result.demographics.find((item) => item.title.endsWith('Race'))
  assert.equal(race.items.length, 2)
  assert.ok(race.items.every((item) => item.value === 1 && item.rows[0].id === 'c1'))
  assert.deepEqual(result.demographics.find((item) => item.title.endsWith('Special Classification')).items.map((item) => item.label), ['Homeless', 'LGBTQ'])
})
test('Unknown demographics are explicit and age is evaluated at period end, capped at today', () => {
  const result = summarizeProgramImpact(data({ from: '2026-11-01', toExclusive: '2027-01-01', clients: [client({ races: [], ethnicity: '', gender: '', dob: '', classifications: [] })] }))
  assert.equal(result.asOf, '2026-12-01')
  assert.ok(result.demographics.every((chart) => chart.items[0].label === 'Unknown/Not Reported'))
  assert.equal(summarizeProgramImpact(data()).asOf, '2026-11-30')
})
test('Age bands are disjoint at birthdays 18, 50 and 51; invalid and future DOBs stay unknown', () => {
  assert.equal(programImpactAge('2008-12-02', '2026-12-01'), 'Youth (17 and under)')
  assert.equal(programImpactAge('2008-12-01', '2026-12-01'), 'Adult (18–49)')
  assert.equal(programImpactAge('1976-12-01', '2026-12-01'), 'Elder Adults (50+)')
  assert.equal(programImpactAge('1975-12-01', '2026-12-01'), 'Elder Adults (50+)')
  for (const dob of ['', '2026-02-30', '2027-01-01']) assert.equal(programImpactAge(dob, '2026-12-01'), 'Unknown/Not Reported')
})
test('Choice decoding supports multi-select numeric/formatted values and retains unmapped values', () => {
  assert.deepEqual(model.programImpactChoiceLabels('125570000,125570001,125570000', undefined, ['White', 'Asian']), ['White', 'Asian'])
  assert.deepEqual(model.programImpactChoiceLabels('125570000,125570001', 'White; Asian', []), ['White', 'Asian'])
  assert.deepEqual(model.programImpactChoiceLabels('125570099', undefined, []), ['Unmapped choice (125570099)'])
})
test('Three RISE attendance rows produce one session and one hour; detail/date distinguish other sessions', () => {
  const sessions = programImpactSessions([service(), service({ id: 's2', clientId: 'c2' }), service({ id: 's3', clientId: 'c3' }), service({ id: 's4', serviceDetail: 'CARE' }), service({ id: 's5', date: '2026-11-29' }), service({ id: 's6', service: 'Group Registration' }), service({ id: 's7', program: 'DV Outreach' })])
  assert.equal(sessions.length, 3)
  assert.equal(sessions.find((session) => session.detail === 'RISE' && session.date === '2026-11-30').rows.length, 3)
  assert.equal(sessions.reduce((sum, session) => sum + session.minutes, 0), 180)
  const varied = programImpactSessions([service(), service({ id: 's2', minutes: 30 })])[0]
  assert.equal(varied.minutes, 60)
  assert.equal(varied.durationVaries, true)
})
test('Referrals group by destination; service category and service breakdowns preserve hours and contributing rows', () => {
  const result = summarizeProgramImpact(data({ services: [service({ service: 'External Referral', referralDestination: 'Housing', minutes: 30 }), service({ id: 's2', service: 'Internal Referral', referralDestination: 'Housing', minutes: 15 }), service({ id: 's3', service: 'Legal Referrals', referralDestination: '', minutes: 15 })] }))
  assert.equal(result.referrals.find((item) => item.label === 'Housing').value, 2)
  assert.equal(result.referrals.find((item) => item.label === 'Housing').hours, .75)
  assert.equal(result.referrals.find((item) => item.label === 'Destination not recorded').value, 1)
  assert.equal(result.categories[0].hours, 1)
  assert.equal(result.serviceTypes.length, 3)
})
test('Bed nights clip to period and merge overlapping stays per client; LOS uses full completed stays', () => {
  const result = programBedMetrics([bed({ checkIn: '2025-12-30', checkOut: '2026-01-03' }), bed({ id: 'b2', checkIn: '2026-01-02', checkOut: '2026-01-06' }), bed({ id: 'b3', clientId: 'c2', checkIn: '2026-01-30', checkOut: '2026-02-04' })], '2026-01-01', '2026-02-01', '2026-02-10')
  assert.equal(result.bedNights, 7)
  assert.equal(result.completed.length, 2)
  assert.equal(result.averageStay, 4)
  assert.equal(result.occupied.length, 3)
})
test('Open beds count through last night but do not enter completed LOS; future and invalid stays are excluded', () => {
  const result = programBedMetrics([bed({ checkOut: '' }), bed({ id: 'future', checkIn: '2026-01-15', checkOut: '' }), bed({ id: 'bad', checkIn: '2026-01-10', checkOut: '2026-01-01' }), bed({ id: 'missing', checkIn: '' }), bed({ id: 'impossible', checkIn: '2026-02-30' })], '2026-01-01', '2026-02-01', '2026-01-05')
  assert.equal(result.bedNights, 4)
  assert.equal(result.averageStay, null)
  assert.equal(result.invalid.length, 3)
  const sameDay = programBedMetrics([bed({ checkOut: '2026-01-01' })], '2026-01-01', '2026-02-01', '2026-02-01')
  assert.equal(sameDay.averageStay, 0)
  assert.equal(sameDay.bedNights, 0)
})
test('REACH and DV Outreach suppress beds, and groups apply only to REACH', () => {
  assert.equal(model.programHasBeds('DV Outreach'), false)
  assert.equal(model.programHasBeds('REACH Center'), false)
  assert.equal(model.programHasBeds('Autumn House'), true)
  assert.equal(model.programHasGroups('REACH Center'), true)
  assert.equal(model.programHasGroups('DV Outreach'), false)
})

function loaderHarness() {
  const reads = [], scopes = [], cacheKeys = []
  const programs = ['Autumn House', 'DV Outreach', 'CAAFA Shelter', 'DVSTOP', 'Faith House', 'REACH Center']
  const mocks = {
    './reporting/reportEligibility': reportEligibility,
    './impactMetrics': { readImpactRows: async (table, query) => {
      reads.push({ table, query })
      if (table === 'cmps_programenrollment1s') return [{ cmps_programenrollment1id: 'e1', cmps_recordid: 'PE-1', cmps_program: 125570000, _cmps_clientid_value: 'c1', cmps_clientspecialclassification1: '125570000,125570001' }, { cmps_programenrollment1id: 'foreign', cmps_program: 125570001, _cmps_clientid_value: 'c2' }]
      if (table === 'cmps_clientprofiles') return [{ cmps_clientprofileid: 'c1', cmps_recordid: 'CP-1', cmps_name: 'Example', cmps_dateofbirth: '2000-01-01', cmps_race: '125570000,125570001', cmps_gender: 125570000, cmps_ethnicity: 125570000 }]
      if (table === 'cmps_helplines') return [{ cmps_helplineid: 'call1', cmps_program: 125570000, cmps_dateofcontact: '2026-11-30', cmps_contacttype: 125570000, cmps_createdby: 'Alex' }, { cmps_helplineid: 'call2', cmps_program: 125570001, cmps_dateofcontact: '2026-11-30', cmps_createdby: 'Other' }]
      if (table === 'cmps_bedenrollments') return [{ cmps_bedenrollmentid: 'b1', cmps_recordid: 'BE-1', _cmps_programenrollment_value: 'e1', cmps_checkindate: '2026-11-01', cmps_checkoutdate: '', cmps_createdby: 'Alex' }, { cmps_bedenrollmentid: 'foreign', _cmps_programenrollment_value: 'foreign', cmps_checkindate: '2026-11-01', cmps_createdby: 'Other' }]
      throw new Error(table)
    } },
    './impactMath': { impactPeriodRange: () => ({ from: '2026-11-01', toExclusive: '2026-12-01' }) },
    './impactLoadCache': { readSharedCachedImpact: (_cache, key, signal, load) => { cacheKeys.push(key); return load(signal) } },
    './serviceDrilldown': { loadServiceDrilldown: async (scope, range) => { scopes.push({ scope, range }); return [service({ program: scope.programs[0], contactMethod: 'Phone' }), service({ id: 's2', recordId: 'SV-2', program: scope.programs[0], contactMethod: 'Phone' })] } },
    './archive': { excludeArchived: (filter) => `(${filter}) and cmps_isarchived ne 125570000` },
    './programEnrollment': { PROGRAM_ENROLLMENT_FIELDS: [{ field: 'cmps_program', options: programs }, { field: 'cmps_clientspecialclassification1', options: ['Homeless', 'LGBTQ'] }] },
    './clientProfile': { CLIENT_PROFILE_FIELDS: [{ field: 'cmps_race', options: ['White', 'Asian'] }, { field: 'cmps_gender', options: ['Female'] }, { field: 'cmps_ethnicity', options: ['Unknown/Not Reported'] }] },
    './helpline': { HELPLINE_PROGRAM_OPTIONS: [...programs.slice(0, 5), 'SV Helpline'], HELPLINE_CONTACT_TYPE_OPTIONS: ['Phone Call'] },
    './programImpactModel': model,
    './impactCallMath': callMath,
  }
  const exports = {}, compiled = ts.transpileModule(readFileSync(new URL('./programImpact.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2023 } }).outputText
  new Function('require', 'exports', compiled)((name) => { assert.ok(mocks[name], name); return mocks[name] }, exports)
  return { load: exports.loadProgramImpact, reads, scopes, cacheKeys }
}
test('Program loader rejects unauthorized programs and missing staff identities before reading', async () => {
  const h = loaderHarness(), signal = new AbortController().signal
  await assert.rejects(h.load({ staffName: 'Alex', canViewTeam: true, authorizedPrograms: ['DV Outreach'] }, 'Autumn House', 'month', signal), /not available/)
  await assert.rejects(h.load({ staffName: '', canViewTeam: false, authorizedPrograms: ['Autumn House'] }, 'Autumn House', 'month', signal), /display name/)
  assert.equal(h.reads.length, 0)
})
test('Program loader uses scoped service range and enrollment classifications, decodes demographics and filters foreign records', async () => {
  const h = loaderHarness(), signal = new AbortController().signal
  const result = await h.load({ staffName: 'Alex', canViewTeam: false, authorizedPrograms: ['Autumn House'] }, 'Autumn House', 'month', signal)
  assert.deepEqual(h.scopes[0], { scope: { staffName: 'Alex', canViewTeam: false, allowedStaff: undefined, programs: ['Autumn House'] }, range: { startDate: '2026-11-01', endDate: '2026-11-30' } })
  assert.equal(result.clients.length, 1)
  assert.deepEqual(result.clients[0].races, ['White', 'Asian'])
  assert.deepEqual(result.clients[0].classifications, ['Homeless', 'LGBTQ'])
  assert.equal(result.clients[0].enrollments[0].enrollmentRecordId, 'PE-1')
  assert.equal(result.calls.length, 1)
  assert.equal(result.beds.length, 0)
  assert.match(h.reads.find((read) => read.table === 'cmps_helplines').query.$filter, /cmps_createdby eq 'Alex'/)
  assert.ok(h.reads.every((read) => read.table !== 'cmps_bedenrollments'))
})
test('REACH transition queries historical SV Helpline, beds are not queried, and role scopes cache separately', async () => {
  const h = loaderHarness(), signal = new AbortController().signal
  const reach = await h.load({ staffName: 'Alex', canViewTeam: true, authorizedPrograms: ['REACH Center'] }, 'REACH Center', 'month', signal)
  assert.equal(reach.calls.length, 1)
  assert.equal(reach.calls[0].source, 'reach-service')
  assert.deepEqual(reach.calls[0].services.map((row) => row.recordId), ['SV-1', 'SV-2'])
  assert.equal(h.reads.some((read) => read.table === 'cmps_helplines'), false, 'REACH Helpline must not be queried after October 2026')
  await h.load({ staffName: 'Alex', canViewTeam: true, authorizedPrograms: ['DV Outreach'] }, 'DV Outreach', 'month', signal)
  assert.ok(h.reads.every((read) => read.table !== 'cmps_bedenrollments'))
  assert.ok(h.reads.some((read) => read.table === 'cmps_helplines' && /cmps_program eq 125570001/.test(read.query.$filter)))
  await h.load({ staffName: 'Alex', canViewTeam: false, authorizedPrograms: ['DV Outreach'] }, 'DV Outreach', 'month', signal)
  assert.notEqual(h.cacheKeys[1], h.cacheKeys[2])
})
