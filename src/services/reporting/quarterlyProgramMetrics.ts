import { reportDay } from '../desDvReport'
import { SERVICE_CATEGORY_OPTIONS } from '../services'
import { ageAt, buildQuarterlyContext, calculateReachCalls, inPeriod, programName, rowId, sourceRecord, text } from './quarterlyShared'
import type { QuarterlyCalculation, QuarterlyInput, QuarterlySection, QuarterlyDownload } from './quarterlyTypes'
import type { ReportRow } from './reportTypes'
import { reportDateDisplay } from './reportDateDisplay'

const labels = (value: string) => value.toLowerCase().trim()
const enrolled = (row: ReportRow) => ['enrolled', 're-enrolled'].includes(labels(text(row, 'EnrollmentStatus')))
const validEnd = (row: ReportRow) => !text(row, 'ServiceEndDate') || reportDay(text(row, 'ServiceEndDate')) !== null
const numeric = (value: unknown): number | null => value === null || value === undefined || value === '' || !Number.isFinite(Number(value)) || Number(value) < 0 ? null : Number(value)

export function calculateQuarterlyProgramMetrics(input: QuarterlyInput): QuarterlyCalculation {
  const { snapshot, period, program } = input, context = buildQuarterlyContext(input), warnings: string[] = [], sections: QuarterlySection[] = []
  if (reportDay(input.asOf) === null) throw new Error('A valid reporting as-of date is required.')
  const through = input.asOf < period.end ? input.asOf : period.end
  if (through < period.end) warnings.push(`Results include activity through ${input.asOf}; future dated activity is excluded.`)
  const missing = (tables: string[]) => tables.map(name => snapshot.unavailable[name] || (!(name in snapshot.tables) ? `${name} was not read.` : '')).filter(Boolean).join(' ')
  const coreUnavailable = missing(['Client_Profile', 'ProgramEnrollment', 'documents']), serviceUnavailable = missing(['Client_Profile', 'ProgramEnrollment', 'Services', 'documents', 'Links'])
  const parent = (row: ReportRow) => context.enrollments.get(context.sourceEnrollments.get(rowId(row)) || '')
  const clientOf = (enrollment: ReportRow) => context.clients.get(context.enrollmentClients.get(rowId(enrollment)) || '')
  const programs = new Set(input.programs ?? [program])
  const inScope = (row: ReportRow) => programs.has(programName(row))
  const services = (snapshot.tables.Services || []).filter(row => { const enrollment = parent(row); return enrollment && clientOf(enrollment) && inScope(enrollment) })
  function cohort(from: string, to: string) {
    const clients = new Map<string, { client: ReportRow; enrollment: ReportRow; date: string; evidence: ReportRow }>()
    if (to < from) return clients
    const add = (enrollment: ReportRow, date: string, evidence = enrollment) => { const client = clientOf(enrollment); if (client) { const key = rowId(client, 'document_id'), previous = clients.get(key); if (!previous || date < previous.date) clients.set(key, { client, enrollment, date, evidence }) } }
    for (const enrollment of context.enrollments.values()) {
      if (!inScope(enrollment) || !enrolled(enrollment)) continue
      const start = text(enrollment, 'ServiceStartDate'), end = text(enrollment, 'ServiceEndDate')
      if (reportDay(start) === null || !validEnd(enrollment) || (end && end < start)) { warnings.push('An enrollment has invalid dates; its client is retained only when a qualifying service provides evidence.'); continue }
      // Nonresidential client activity is evidenced by actual services.
      if (['DV Outreach', 'REACH Center'].includes(programName(enrollment)) || labels(text(enrollment, 'ProgramType')) === 'non-residential' || labels(text(enrollment, 'ProjectType')) === 'services only') continue
      if (labels(text(enrollment, 'ProgramType')) !== 'residential' && !['emergency shelter', 'transitional housing'].includes(labels(text(enrollment, 'ProjectType')))) { warnings.push('Enrollment-only client eligibility requires verified residential program/project type. Unclassified enrollments count only when supported by actual services.'); continue }
      if (start <= to && (!end || end >= from)) add(enrollment, start > from ? start : from)
    }
    for (const service of services) { const date = text(service, 'DateofService'), enrollment = parent(service)!; if (inPeriod(date, from, to)) add(enrollment, date, service) }
    return clients
  }
  const quarterClients = cohort(period.start, through), yearClients = cohort(period.yearStart, through)
  const clientUnavailable = coreUnavailable || serviceUnavailable
  const members = [...quarterClients.values()]
  const adult = members.filter(row => ageAt(row.client, row.enrollment, row.date).group === 'Adult').length
  const child = members.filter(row => ageAt(row.client, row.enrollment, row.date).group === 'Child').length
  const unknown = members.length - adult - child
  sections.push({ id: 'program-clients', title: 'Clients served', description: 'Distinct clients across the selected programs; fiscal YTD is calculated from the full July-to-report-end window.', tab: 'clients', columns: [{ key: 'Period', label: 'Period' }, { key: 'Clients', label: 'Distinct clients', numeric: true }, { key: 'Adults', label: 'Adults', numeric: true }, { key: 'Children', label: 'Children', numeric: true }, { key: 'Unknown', label: 'Unknown adult/child', numeric: true }], rows: [{ Period: 'Quarter', Clients: quarterClients.size, Adults: adult, Children: child, Unknown: unknown }, { Period: `Fiscal YTD (${period.yearStart}–${period.end})`, Clients: yearClients.size, Adults: [...yearClients.values()].filter(r => ageAt(r.client, r.enrollment, r.date).group === 'Adult').length, Children: [...yearClients.values()].filter(r => ageAt(r.client, r.enrollment, r.date).group === 'Child').length, Unknown: [...yearClients.values()].filter(r => ageAt(r.client, r.enrollment, r.date).group === 'Unknown').length }], unavailable: clientUnavailable || undefined })
  const quarterServices = services.filter(row => inPeriod(text(row, 'DateofService'), period.start, through))
  const categories = new Map<string, { clients: Set<string>; occurrences: number; minutes: number; invalidTime: boolean }>()
  for (const category of SERVICE_CATEGORY_OPTIONS) categories.set(category, { clients: new Set<string>(), occurrences: 0, minutes: 0, invalidTime: false })
  let invalidMinutes = false, totalMinutes = 0
  for (const service of quarterServices) {
    const category = text(service, 'ServiceCategory') || 'Unknown category', entry = categories.get(category) || { clients: new Set<string>(), occurrences: 0, minutes: 0, invalidTime: false }
    const enrollment = parent(service)!, client = clientOf(enrollment)!, minutes = numeric(service.Minutes ?? (numeric(service.InHours) === null ? null : Number(service.InHours) * 60))
    entry.clients.add(rowId(client, 'document_id')); entry.occurrences++
    if (minutes === null) { entry.invalidTime = true; invalidMinutes = true } else { entry.minutes += minutes; totalMinutes += minutes }
    categories.set(category, entry)
  }
  if (invalidMinutes) warnings.push('Some service minutes are missing or invalid. Affected category and overall hours are unavailable; service and client counts remain visible.')
  sections.push({ id: 'program-services', title: 'Client services by current category', description: 'Distinct clients may appear in more than one category. Each service occurrence contributes its stored minutes once.', tab: 'services', columns: [{ key: 'Category', label: 'Primary category' }, { key: 'Clients', label: 'Distinct clients', numeric: true }, { key: 'Occurrences', label: 'Occurrences', numeric: true }, { key: 'Hours', label: 'Hours', numeric: true }], rows: [...categories].sort(([a], [b]) => a.localeCompare(b)).map(([Category, entry]) => ({ Category, Clients: entry.clients.size, Occurrences: entry.occurrences, Hours: entry.invalidTime ? null : entry.minutes / 60 })), unavailable: serviceUnavailable || snapshot.unavailableFields?.['Services.ServiceCategory'] || undefined })

  const bedUnavailable = missing(['Client_Profile', 'ProgramEnrollment', 'BedEnrollment', 'documents', 'Links']), first = reportDay(period.start)!, last = reportDay(period.end)! + 1, today = reportDay(input.asOf)!
  const bedContributions = new Map<ReportRow, number>(), exitContributions = new Map<ReportRow, number>()
  const petEnrollments = new Map<string, ReportRow>()
  let bednights = 0, invalidBeds = false
  const latestEnds = new Map<string, number>()
  const stays = [...(snapshot.tables.BedEnrollment || [])].sort((a, b) => (reportDay(text(a, 'CheckInDate')) ?? Infinity) - (reportDay(text(b, 'CheckInDate')) ?? Infinity))
  for (const stay of stays) {
    const enrollment = parent(stay), client = enrollment && clientOf(enrollment)
    if (!enrollment || !client || !inScope(enrollment)) continue
    const start = reportDay(text(stay, 'CheckInDate')), endText = text(stay, 'CheckOutDate'), end = endText ? reportDay(endText) : today
    if (start === null || end === null || end < start || !Number.isFinite(today)) { invalidBeds = true; continue }
    const from = Math.max(start, first), to = Math.min(end, last, today)
    if (to <= from) continue
    const id = rowId(client, 'document_id'), previousEnd = latestEnds.get(id)
    if (previousEnd !== undefined && previousEnd > from) warnings.push('Overlapping bed records are counted separately, matching established bednight behavior; review duplicate stays.')
    latestEnds.set(id, Math.max(previousEnd ?? -Infinity, to)); bednights += to - from; bedContributions.set(stay, to - from)
  }
  if (invalidBeds) warnings.push('Invalid bed dates prevent a complete bednight total; repair the source dates and rerun.')
  const exited = new Map<string, number>(), exitRows: Array<{ client: string; start: number; end: number }> = []
  let invalidExit = false
  for (const enrollment of context.enrollments.values()) {
    if (!inScope(enrollment) || !enrolled(enrollment)) continue
    const client = clientOf(enrollment), endText = text(enrollment, 'ServiceEndDate')
    if (!client || !inPeriod(endText, period.start, through)) continue
    const start = reportDay(text(enrollment, 'ServiceStartDate')), end = reportDay(endText)!
    if (start === null || end < start || end > today) { invalidExit = true; continue }
    exitContributions.set(enrollment, end - start)
    const id = rowId(client, 'document_id'); exited.set(id, (exited.get(id) || 0) + end - start); exitRows.push({ client: id, start, end })
  }
  for (const [index, exit] of exitRows.entries()) if (exitRows.slice(0, index).some(previous => previous.client === exit.client && previous.end > exit.start && previous.start < exit.end)) warnings.push('Completed enrollment stays overlap for an exiting client; average LOS includes both stays under the proposed client-level rule.')
  const los = coreUnavailable || invalidExit || !exited.size ? null : [...exited.values()].reduce((a, b) => a + b, 0) / exited.size

  const householdUnavailable = missing(['Household', 'HouseholdHistory', 'HouseholdLinks']), history = new Map((snapshot.tables.HouseholdHistory || []).map(r => [rowId(r), r]))
  const membersByHousehold = new Map<string, Set<string>>(), allMemberships = new Map<string, Set<string>>()
  for (const link of snapshot.tables.HouseholdLinks || []) {
    const membership = history.get(rowId(link, 'RecordId')), id = text(link, 'ClientId').toLowerCase(), hh = text(link, 'HouseholdId').toLowerCase()
    if (!membership || !id || !hh || labels(text(membership, 'Status')) !== 'active') continue
    const all = allMemberships.get(id) || new Set<string>(); all.add(hh); allMemberships.set(id, all)
    if (labels(text(membership, 'RelationshipToHoH')) !== 'self') continue
    const heads = membersByHousehold.get(hh) || new Set<string>(); heads.add(id); membersByHousehold.set(hh, heads)
  }
  const verifiedHeads = new Set([...membersByHousehold.values()].filter(heads => heads.size === 1).map(heads => [...heads][0]).filter(id => allMemberships.get(id)?.size === 1))
  const pets = new Map<string, number>(), reportedPets = new Map<string, Set<number>>(); let invalidPets = false, unknownHead = false
  for (const enrollment of context.enrollments.values()) {
    if (!inScope(enrollment) || !enrolled(enrollment)) continue
    const client = clientOf(enrollment), start = text(enrollment, 'ServiceStartDate'), end = text(enrollment, 'ServiceEndDate')
    if (through < period.start || !client || reportDay(start) === null || !validEnd(enrollment) || start > through || (end && end < period.start)) continue
    if (labels(text(enrollment, 'PetsToShelter')) !== 'yes') continue
    const id = rowId(client, 'document_id')
    if (!verifiedHeads.has(id)) { unknownHead = true; continue }
    const count = numeric(enrollment.NumPets)
    if (count === null || !Number.isInteger(count) || count === 0) { invalidPets = true; continue }
    if (count > (pets.get(id) || 0)) petEnrollments.set(id, enrollment)
    pets.set(id, Math.max(pets.get(id) || 0, count)); const values = reportedPets.get(id) || new Set<number>(); values.add(count); reportedPets.set(id, values)
  }
  if ([...reportedPets.values()].some(values => values.size > 1)) warnings.push('Pet counts differ across transfers; pets served uses each verified head of household’s maximum count across the selected programs and quarter.')
  const petFieldsUnavailable = ['ProgramEnrollment.PetsToShelter', 'ProgramEnrollment.NumPets'].some(key => snapshot.unavailableFields?.[key])
  const petUnavailable = coreUnavailable || householdUnavailable || petFieldsUnavailable || unknownHead || invalidPets
  if (unknownHead) warnings.push('Pet-bearing enrollments lack a unique verified current head of household. Pet totals are unavailable rather than counting household members as heads.')
  if (invalidPets) warnings.push('Pet-bearing enrollments contain missing, zero, negative or non-integer pet counts; pet totals are unavailable.')
  if (!householdUnavailable) warnings.push('Pet-parent identity uses current active Household History membership, which has no effective dates. Historical results require review after household changes.')

  const ambiguousBases = new Set([...programs].filter(name => name.endsWith(' Transitional')).map(name => name.replace(/ Transitional$/, '')).filter(base => !programs.has(base)))
  const projectAmbiguity = (table: string, dateField: string) => (snapshot.tables[table] || []).some(row => ambiguousBases.has(programName(row)) && inPeriod(text(row, dateField), period.start, through)) ? 'Standalone source records do not distinguish the transitional project from the base program.' : ''
  const eventUnavailable = missing(['Event']) || projectAmbiguity('Event', 'EventDate'), events = (snapshot.tables.Event || []).filter(r => inScope(r) && inPeriod(text(r, 'EventDate'), period.start, through))
  const attendance = events.map(row => numeric(row.TotalAttendance)), attendanceUnknown = attendance.some(value => value === null)
  if (attendanceUnknown) warnings.push('One or more events has unknown attendance; total attendance is unavailable rather than substituting zero.')
  const reach = programs.has('REACH Center') ? calculateReachCalls(input) : undefined
  const otherCalls = (snapshot.tables.Helpline || []).filter(row => inScope(row) && programName(row) !== 'REACH Center' && inPeriod(text(row, 'DateOfContact'), period.start, through))
  const calls = { rows: [...(reach?.rows ?? []), ...otherCalls.map(row => sourceRecord(input, row, 'Helpline', 'Calls', 1))], warnings: reach?.warnings || [], unavailable: missing(['Helpline']) || projectAmbiguity('Helpline', 'DateOfContact') || reach?.unavailable }
  const callCount = calls.rows.reduce((sum, row) => sum + Number(row.Contribution || 0), 0)
  warnings.push(...calls.warnings)
  const activityRows: ReportRow[] = [
    { Measure: 'Bednights', Value: bedUnavailable || invalidBeds ? null : bednights, Basis: 'Check-in included; checkout and current day excluded' },
    { Measure: 'Average length of stay (days)', Value: los, Basis: `${exited.size} distinct exiting clients; sum completed enrollment days per client, then average` },
    { Measure: 'Pet parents', Value: petUnavailable ? null : pets.size, Basis: 'Unique verified current heads of household with pets' },
    { Measure: 'Pets served', Value: petUnavailable ? null : [...pets.values()].reduce((a, b) => a + b, 0), Basis: 'Maximum reported pets per verified head across selected programs this quarter' },
    { Measure: 'Pet service hours', Value: serviceUnavailable || snapshot.unavailableFields?.['Services.ServiceCategory'] || categories.get('Pet Services')?.invalidTime ? null : (categories.get('Pet Services')?.minutes || 0) / 60, Basis: 'Current Pet Services primary category; stored minutes divided by 60' },
    { Measure: 'Calls', Value: calls.unavailable ? null : callCount, Basis: reach ? 'Historical Helpline records plus REACH phone services grouped by client/date/time' : 'Historical Helpline records' },
    { Measure: 'Events', Value: eventUnavailable ? null : events.length, Basis: 'Distinct eligible event records' },
    { Measure: 'Attendance', Value: eventUnavailable || attendanceUnknown ? null : attendance.reduce<number>((sum, value) => sum + (value || 0), 0), Basis: 'Sum Total Attendance once, excluding age/gender subtotals' },
  ]
  sections.push({ id: 'program-activity', title: 'Program activity', description: 'Unavailable values remain blank with their reason; they are never substituted with zero.', tab: 'activity', columns: [{ key: 'Measure', label: 'Measure' }, { key: 'Value', label: 'Quarter', numeric: true }, { key: 'Basis', label: 'Counting basis' }], rows: activityRows })
  for (const [label, reason] of [['Client totals', clientUnavailable], ['Service totals', serviceUnavailable], ['Bednights', bedUnavailable], ['Pet totals', householdUnavailable], ['Events', eventUnavailable], ['Calls', calls.unavailable]] as const) if (reason) warnings.push(`${label} unavailable: ${reason}`)
  // Materialize human-facing evidence only when a user opens a total.
  function detail(title: string, description: string, readRows: () => ReportRow[]): QuarterlyDownload {
    let rows: ReportRow[] | undefined
    return { id: title.toLowerCase().replace(/[^a-z0-9]+/g, '-'), title, description, get rows() { return rows ??= readRows() } }
  }
  function clientDetail(year: boolean, column: string) {
    const window = year ? yearClients : quarterClients
    return detail(`${year ? 'Fiscal YTD' : 'Quarter'} · ${column}`, 'One first qualifying enrollment or service per distinct client in this period.', () => [...window.values()].flatMap(member => {
      const group = ageAt(member.client, member.enrollment, member.date).group
      if (column !== 'Clients' && column !== ({ Adult: 'Adults', Child: 'Children', Unknown: 'Unknown' }[group])) return []
      return [sourceRecord(input, member.evidence, member.evidence === member.enrollment ? 'ProgramEnrollment' : 'Services', column, 1, {
        PeriodStart: year ? period.yearStart : period.start, QualifyingDate: member.date, CountKey: rowId(member.client, 'document_id'),
      })]
    }))
  }
  function serviceDetail(category: string | undefined, column: string) {
    return detail(`${category || 'All services'} · ${column}`, 'Eligible service records in the selected programs and quarter.', () => {
      const seen = new Set<string>()
      return quarterServices.flatMap(row => {
        if (category !== undefined && (text(row, 'ServiceCategory') || 'Unknown category') !== category) return []
        const client = clientOf(parent(row)!)!, id = rowId(client, 'document_id')
        if (column === 'Clients' && seen.has(id)) return []
        seen.add(id)
        const contribution = column === 'Hours' ? (numeric(row.Minutes) ?? Number(row.InHours) * 60) / 60 : 1
        return [sourceRecord(input, row, 'Services', column, contribution)]
      })
    })
  }
  function activityDetail(measure: string): QuarterlyDownload | undefined {
    switch (measure) {
      case 'Bednights': return detail(measure, 'Each bed stay contributes the eligible nights within the quarter.', () => [...bedContributions].map(([row, nights]) => sourceRecord(input, row, 'BedEnrollment', measure, nights)))
      case 'Average length of stay (days)': return detail(measure, 'Completed stay days divided by the number of distinct exiting clients.', () => [...exitContributions].map(([row, days]) => sourceRecord(input, row, 'ProgramEnrollment', measure, days, { DistinctExitingClients: exited.size })))
      case 'Pet parents':
      case 'Pets served': return detail(measure, 'One enrollment per verified household head, using the maximum pet count.', () => [...petEnrollments].map(([id, row]) => sourceRecord(input, row, 'ProgramEnrollment', measure, measure === 'Pets served' ? pets.get(id)! : 1)))
      case 'Pet service hours': return serviceDetail('Pet Services', 'Hours')
      case 'Calls': return detail(measure, 'Historical Helpline records and eligible REACH phone encounters.', () => calls.rows)
      case 'Events':
      case 'Attendance': return detail(measure, 'Eligible events in the selected programs and quarter.', () => events.map(row => sourceRecord(input, row, 'Event', measure, measure === 'Events' ? 1 : Number(row.TotalAttendance))))
    }
  }
  sections[0].drilldown = (row, column) => clientDetail(row.Period !== 'Quarter', column)
  sections[1].drilldown = (row, column) => serviceDetail(String(row.Category), column)
  sections[2].drilldown = row => activityDetail(String(row.Measure))
  const downloads = [clientDetail(false, 'Clients'), clientDetail(true, 'Clients'), activityDetail('Bednights')!, serviceDetail(undefined, 'Hours')]
  downloads[0].unavailable = downloads[1].unavailable = clientUnavailable || undefined
  downloads[2].unavailable = bedUnavailable || (invalidBeds ? 'One or more stays have invalid dates.' : undefined)
  downloads[3].unavailable = serviceUnavailable || (invalidMinutes ? 'One or more services have missing or invalid minutes.' : undefined)
  return { metrics: [{ label: 'Clients served', download: downloads[0].id, value: clientUnavailable ? null : quarterClients.size, detail: 'Distinct clients this quarter' }, { label: 'Distinct clients served, fiscal YTD', download: downloads[1].id, value: clientUnavailable ? null : yearClients.size, detail: `${reportDateDisplay(period.yearStart)} through ${reportDateDisplay(period.end)}` }, { label: 'Bednights', download: downloads[2].id, value: bedUnavailable || invalidBeds ? null : bednights, detail: 'Completed eligible nights' }, { label: 'Service hours', download: downloads[3].id, value: serviceUnavailable || invalidMinutes ? null : totalMinutes / 60, detail: 'All current primary service categories' }], sections, downloads, rules: ['July 1–June 30 fiscal year, named for its ending year. Quarter and YTD clients are independently deduplicated.', 'Residential clients qualify through an active eligible enrollment or actual service. Nonresidential clients qualify through actual service records.', 'Age uses the first qualifying activity in each window; unknown adult/child remains separate.', 'Proposed LOS: completed enrollment stay-days summed per distinct exiting client, then averaged. No exits means N/A. Repeat exits and overlapping stays require business review.', 'Pets use current verified head-of-household membership and maximum count per client across selected programs this quarter. Separate pet episodes and historical membership require acceptance.'], warnings: [...new Set(warnings)] }
}
