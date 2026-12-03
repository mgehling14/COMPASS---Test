import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { impactPeriodRange, summarizeImpact } from './impactMath.ts'
import { compareRecordValues, sortRecordRows } from './recordSorting.ts'
import { readCachedImpact, readSharedCachedImpact } from './impactLoadCache.ts'
import { loadCachedImpactRecord, prefetchImpactRecords } from './impactRecordCache.ts'

test('Impact loads reuse fresh results and refresh expired cache entries', async () => {
  const cache = new Map()
  const controller = new AbortController()
  let now = 1_000, reads = 0
  const load = () => readCachedImpact(cache, 'staff|month', controller.signal, async () => ({ read: ++reads }), () => now, 30_000)
  assert.deepEqual(await load(), { read: 1 })
  assert.deepEqual(await load(), { read: 1 })
  assert.equal(reads, 1)
  now += 30_001
  assert.deepEqual(await load(), { read: 2 })
  assert.equal(reads, 2)
  controller.abort()
  await assert.rejects(load(), { name: 'AbortError' })
})

test('Impact startup preload and a view share one request without coupling cancellation', async () => {
  const cache = new Map(), preload = new AbortController(), view = new AbortController()
  let reads = 0, finish
  const load = (signal) => readSharedCachedImpact(cache, 'staff|month', signal, async () => {
    reads++
    return new Promise((resolve) => { finish = resolve })
  })
  const background = load(preload.signal)
  const clickedView = load(view.signal)
  preload.abort()
  await assert.rejects(background, { name: 'AbortError' })
  finish({ ready: true })
  assert.deepEqual(await clickedView, { ready: true })
  assert.equal(reads, 1)
})

test('Impact detail prefetch is bounded and click loads join its cache', async () => {
  let active = 0, maximum = 0, calls = 0
  const rows = Array.from({ length: 20 }, (_, index) => index)
  await prefetchImpactRecords(rows, async (row) => {
    calls++
    active++
    maximum = Math.max(maximum, active)
    await new Promise((resolve) => setTimeout(resolve, 1))
    active--
    return row
  }, 3)
  assert.equal(calls, rows.length)
  assert.ok(maximum <= 3)

  const first = loadCachedImpactRecord('services:record-1', async () => ({ read: 1 }))
  const second = loadCachedImpactRecord('services:record-1', async () => ({ read: 2 }))
  assert.deepEqual(await first, { read: 1 })
  assert.deepEqual(await second, { read: 1 })
})

test('My Impact reporting periods use calendar week/month/quarter and October fiscal-year boundaries', () => {
  const now = new Date(2026, 10, 19, 12)
  assert.deepEqual(impactPeriodRange('week', now), { from: '2026-11-16', toExclusive: '2026-11-23' })
  assert.deepEqual(impactPeriodRange('month', now), { from: '2026-11-01', toExclusive: '2026-12-01' })
  assert.deepEqual(impactPeriodRange('quarter', now), { from: '2026-10-01', toExclusive: '2027-01-01' })
  assert.deepEqual(impactPeriodRange('fiscal-year', now), { from: '2026-10-01', toExclusive: '2027-10-01' })
  assert.deepEqual(impactPeriodRange('fiscal-year', new Date(2026, 8, 30, 12)), { from: '2025-10-01', toExclusive: '2026-10-01' })
})

test('My Impact summaries deduplicate by COMPASS record ID and count unique clients', () => {
  const services = [
    { id: 'row-a', recordId: 'SV-1', minutes: 60, clientId: 'client-a' },
    { id: 'row-a-copy', recordId: 'SV-1', minutes: 60, clientId: 'client-a' },
    { id: 'row-b', recordId: 'SV-2', minutes: 30, clientId: 'client-a' },
    { id: 'row-c', recordId: 'SV-3', minutes: 30, clientId: 'client-b' },
  ]
  const calls = [
    { id: 'call-a', recordId: 'HL-1' },
    { id: 'call-a-copy', recordId: 'HL-1' },
    { id: 'call-b', recordId: 'HL-2' },
  ]
  const result = summarizeImpact(services, calls)
  assert.equal(result.services.length, 3)
  assert.equal(result.calls.length, 2)
  assert.equal(result.totalHours, 2)
  assert.equal(result.clientsServed, 2)
})

test('Impact detail actions open records through COMPASS in-app viewers', () => {
  const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8')
  const panel = readFileSync(new URL('./ImpactManagementPanel.tsx', import.meta.url), 'utf8')
  const callRecords = readFileSync(new URL('./ImpactCallRecords.tsx', import.meta.url), 'utf8')
  assert.match(app, /function openImpactServiceRecord\([\s\S]*?setSelectedAppNav\('programs'\)[\s\S]*?openServicesDetail\(record\.id, record\.recordId, true\)/)
  assert.match(app, /function openImpactHelplineRecord\([\s\S]*?setSelectedAppNav\('programs'\)[\s\S]*?openHelplineDetail\(record\.id, record\.recordId\)/)
  assert.match(app, /function openImpactClientRecord\([\s\S]*?setSelectedAppNav\('clients'\)[\s\S]*?openClientProfileDetail\(clientId, recordId\)/)
  assert.match(app, /returnToImpact: boolean/)
  assert.match(app, /selectedAppNav === 'reports' && selectedReportsPage === 'impact-management'/)
  assert.match(app, /recordFormView\?\.returnToImpact[\s\S]*?'Back to Impact'/)
  assert.match(app, /origin\.returnToImpact[\s\S]*?setSelectedReportsPage\('impact-management'\)/)
  assert.match(app, /impactClientReturn \? 'Back to Impact' : 'Back to Clients'/)
  assert.match(panel, /onOpenService\(row\)/)
  assert.match(callRecords, /onOpenHelpline\(row\)/)
  assert.match(panel, /onOpenClient\(row\.clientId/)
  assert.doesNotMatch(panel, /main\.aspx|target="_blank"/)
})

test('Active Client Roster is standalone, role-scoped, and independent of cadence', () => {
  const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8')
  const roster = readFileSync(new URL('./activeClientRoster.ts', import.meta.url), 'utf8')
  const panel = readFileSync(new URL('./ActiveClientRosterPanel.tsx', import.meta.url), 'utf8')
  assert.match(app, /impactAuthorizedPrograms = useMemo/)
  assert.match(app, /authorizedPrograms=\{impactReportRole === 'director'/)
  assert.match(app, /roleMatchers: \['reach center', 'reach sv'\]/)
  const rolePermissions = readFileSync(new URL('./rolePermissions.ts', import.meta.url), 'utf8')
  assert.match(rolePermissions, /DEFAULT_ORG_URL = 'https:\/\/org1f466e4e\.crm\.dynamics\.com'/)
  assert.match(rolePermissions, /organization: orgUrl/)
  const roleLoadStart = app.indexOf('setRoleProfilesLoading(true)')
  const roleLoadSection = app.slice(roleLoadStart, roleLoadStart + 1800)
  assert.ok(roleLoadSection.indexOf('setRoleProfiles(profiles)') < roleLoadSection.indexOf('loadRoleRowsForAdmin()'), 'program permissions must be published before the slower admin and staff lookups')
  assert.match(panel, /programsLoading \? <p[^>]*>Loading your program access/)
  assert.match(panel, /programsError \? <p className="error" role="alert">Program access could not be loaded/)
  assert.match(roster, /cmps_serviceenddate eq null/)
  assert.match(roster, /\$orderby': 'cmps_dateofservice desc,cmps_recordid desc'/)
  assert.match(roster, /enrollmentIdsInChunk\.size/)
  assert.match(roster, /readCachedImpact\(rosterCache/)
  const pageReader = readFileSync(new URL('./dataverseRecordPages.ts', import.meta.url), 'utf8')
  assert.match(pageReader, /if \(stopAfterPage\?\.\(records\)\) break/)
  assert.match(roster, /cmps_program eq \$\{value\}/)
  assert.match(panel, /<h2>Active Client Roster<\/h2>/)
  assert.doesNotMatch(panel, /<summary>Active Client Roster/)
  assert.match(panel, /impact-roster-horizontal-scroll-top/)
  assert.match(panel, /impact-roster-horizontal-scroll-bottom/)
  assert.match(panel, /syncHorizontalScroll/)
  assert.match(panel, /import SortableRecordTable from '\.\/SortableRecordTable'/)
  assert.match(panel, /<SortableRecordTable key=\{selectedProgram\} className="impact-roster-table">/)
  assert.match(panel, /data-sort-value=\{row\.clientDob\}/)
  assert.match(panel, /selectedProgram === 'all' \|\| !\['dv outreach', 'reach center'\]/)
  assert.match(panel, /showBedEnrollmentColumns \? <th>Check In<\/th>/)
  assert.match(panel, /showBedEnrollmentColumns \? <th>Check Out<\/th>/)
  assert.match(panel, /showBedEnrollmentColumns \? <th>Bed<\/th>/)
  assert.doesNotMatch(panel, /<th>Program End Date/)
  assert.match(panel, /All programs available to your role/)
  assert.doesNotMatch(panel, /ImpactPeriod|periodRange|period=\{|period\s*\}/i)
  for (const heading of ['Client ID', 'Client Name', 'DOB', 'Program', 'Program Start', 'Assigned Staff', 'Last Service', 'Service Category', 'Service', 'Check In', 'Check Out', 'Bed']) assert.ok(panel.includes(heading), `missing roster column ${heading}`)
  assert.match(panel, /'Client Profile', onOpenClient, row/)
  assert.match(panel, /'Program Enrollment', onOpenProgramEnrollment, row/)
  assert.match(panel, /'Service', onOpenService, row/)
  assert.match(panel, /'Bed Enrollment', onOpenBedEnrollment, row/)
  assert.doesNotMatch(panel, /main\.aspx|target="_blank"/)
  const css = readFileSync(new URL('../index.css', import.meta.url), 'utf8')
  assert.match(css, /\.impact-roster-table \{[^}]*font-size: \.78rem/s)
  assert.match(css, /\.hub-main > \.impact-management \{[^}]*align-self: stretch/s)
  assert.match(css, /\.impact-management \{[^}]*grid-template-columns: minmax\(0, 1fr\)/s)
})

test('My Impact shows aggregates before resolving client display names', () => {
  const panel = readFileSync(new URL('./ImpactManagementPanel.tsx', import.meta.url), 'utf8')
  const service = readFileSync(new URL('./impactMetrics.ts', import.meta.url), 'utf8')
  assert.ok(panel.indexOf('setMetrics(result)') < panel.indexOf('loadImpactEnrollmentDetails(result.services'), 'aggregate metrics must render before client enrollment lookups')
  assert.ok(panel.indexOf('setLoading(false)') < panel.indexOf('loadImpactEnrollmentDetails(result.services'), 'the blocking loading state must end before client enrollment lookups')
  assert.match(service, /export function loadImpactEnrollmentDetails\(/)
  assert.match(service, /export function loadImpactClientDetails\(/)
  assert.match(service, /clientRecordId: '', clientName: ''/)
  assert.match(service, /clientCountReady: false/)
})

test('Impact startup warms the authorized default period and record lists warm detail views', () => {
  const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8')
  const panel = readFileSync(new URL('./ImpactManagementPanel.tsx', import.meta.url), 'utf8')
  const services = readFileSync(new URL('./services.ts', import.meta.url), 'utf8')
  const helpline = readFileSync(new URL('./helpline.ts', import.meta.url), 'utf8')
  const clientProfile = readFileSync(new URL('./clientProfile.ts', import.meta.url), 'utf8')
  assert.match(app, /if \(!canViewReports \|\| isUserPreview[^\n]*\) return[\s\S]*?prefetchStaffImpact\(staffName\)/)
  assert.match(panel, /prefetchServicesDetailRecords\(detail\.services\.slice\(0, 12\)\)/)
  assert.match(panel, /prefetchHelplineDetailRecords\(detail\.calls\.filter\(\(row\) => row\.source !== 'reach-service'\)\.slice\(0, 12\)\)/)
  assert.match(panel, /prefetchServicesDetailRecords\(detail\.calls\.flatMap/)
  assert.match(services, /loadCachedImpactRecord\(key, \(\) => loadServicesDetailRecordUncached/)
  assert.match(helpline, /loadCachedImpactRecord\(helplineDetailCacheKey\(rowId, recordIdHint\)/)
  assert.match(panel, /canOpenClientRecords && detail\?\.calls\?\.length/)
  assert.match(clientProfile, /loadCachedImpactRecord\(clientProfileDetailCacheKey\(rowId, recordIdHint\)/)
})

test('Roster date columns sort oldest to newest with the shared folder sort rules', () => {
  const rows = [{ date: '2026-11-19' }, { date: '2025-01-02' }, { date: '2026-01-01' }]
  assert.deepEqual(sortRecordRows(rows, (row) => row.date, 'date', 'ascending').map((row) => row.date), ['2025-01-02', '2026-01-01', '2026-11-19'])
  assert.equal(compareRecordValues('2025-01-02', '2026-11-19', 'date', 'ascending') < 0, true)
})
