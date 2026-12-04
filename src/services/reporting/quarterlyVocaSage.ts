import { reportDate, reportDay } from '../desDvReport'
import { buildQuarterlyContext, programName, rowId, sourceRecord, text } from './quarterlyShared'
import type { QuarterlyCalculation, QuarterlyColumn, QuarterlyDownload, QuarterlyInput, QuarterlySection } from './quarterlyTypes'
import type { ReportRow } from './reportTypes'

const TOTAL = 'Agency total'
const UNKNOWN = 'Unknown / Not Reported'
const sageClasses = ['Case management', 'Advocacy', 'Needs review'] as const
type SageClass = typeof sageClasses[number]
// Remaining identified subcategories without a keyword use Hanna's advocacy fallback.
// Adult/Child and Initial/Review are meaningful only under Assessment and FOCUS.
const sageAdvocacyRemainder = new Set(['pet transportation', 'hotel voucher', 'crisis intervention', 'individual counseling', 'indivdual counseling', 'group registration', 'dv education', 'online learning resources'])
function sageHourClass(row: ReportRow): SageClass {
  const category = text(row, 'ServiceCategory'), service = text(row, 'Service').toLowerCase()
  if (/\b(?:intakes?|discharges?|assessments?|focus)\b/i.test(category + ' ' + service)) return 'Case management'
  if (/\bprotective[ -]+orders?[ -]+assistance\b/.test(service)) return 'Case management'
  if (service === 'self-advocacy development') return 'Case management'
  const generalSupport = /\bgeneral[ -]+support\b/.test(service)
  const caseTerm = /\b(?:navigation|referrals?|development|care|child[ -]?care|relocation|coordination|preparation|interpretation|goal[ -]+setting|literacy|planning|coaching)\b/.test(service)
    || service === 'tech safety panning' || (!generalSupport && /\bsupport\b/.test(service))
  const advocacyTerm = generalSupport || /\b(?:assistance|advocacy|adovcacy|program information only)\b/.test(service)
  if (caseTerm && advocacyTerm) return 'Needs review'
  if (caseTerm) return 'Case management'
  if (advocacyTerm || sageAdvocacyRemainder.has(service)) return 'Advocacy'
  return 'Needs review'
}
const SHELTERS = new Set(['Autumn House', 'CAAFA Shelter', 'Faith House', 'Faith House Transitional'])
const VOCA_PROGRAMS = ['Autumn House', 'CAAFA Shelter', 'DV Outreach', 'DVSTOP', 'Faith House', 'REACH Center']
const SAGE_PROGRAMS = ['DV Shelter', 'DV Outreach', 'DVSTOP', 'REACH Center']
const SAFETY_SERVICES = new Set(['physcial safety planning', 'physical safety planning', 'emotional safety planning'])
const COUNSELING_SERVICES = new Set(['indivdual counseling', 'individual counseling'])
const COMPENSATION_MEASURES = [
  { key: 'Information', label: 'Provided information on compensation' },
  { key: 'Qualified', label: 'Victim qualified for compensation' },
  { key: 'NotQualified', label: 'Victim not qualified for compensation' },
] as const
const VICTIM_TYPES = [
  'Adult Physical Assault (Includes Aggravated and Simple Assault)', 'Adult Sexual Assault',
  'Adults Sexually Abused/Assaulted as Children', 'Arson', 'Bullying (Verbal, Cyber, or Physical)',
  'Burglary', 'Child Physical Abuse or Neglect', 'Child Pornography', 'Child Sexual Abuse/Assault',
  'Domestic and/or Family Violence', 'DUI/DWI Incidents', 'Elder Abuse or Neglect',
  'Hate Crime: Racial/Religious/Gender/Sexual Orientation', 'Hate Crime: Other',
  'Human Trafficking: Labor', 'Human Trafficking: Sex', 'Identity Theft/Fraud/Financial Crime',
  'Kidnapping (non-custodial)', 'Kidnapping (custodial)', 'Mass Violence (Domestic/International)',
  'Other Vehicular Victimization (e.g., Hit and Run)', 'Robbery', 'Stalking/Harassment',
  'Survivors of Homicide Victims', 'Teen Dating Victimization', 'Terrorism (Domestic/International)',
  'Violation of a Court (Protective) Order',
]
const DIRECT_PANELS = [
  { label: 'Information and Referral', field: 'InformationandReferral', aliases: ['information & referral'] },
  { label: 'Personal Advocacy/Accompaniment', field: 'PersonalAdvocacyAccompaniment', aliases: ['personal advocacy & accompaniment', 'personal advocacy / accompaniment'] },
  { label: 'Emotional Support or Safety Services', field: 'EmotionalSupportorSafetyServices', aliases: ['emotional support/safety services'] },
  { label: 'Shelter/Housing Services', field: 'ShelterHousingServices', aliases: ['shelter / housing services'] },
  { label: 'Criminal Justice System Assistance', field: 'CriminalCivilJusticeAssistance', aliases: ['criminal/civil justice assistance', 'criminal / civil justice assistance'] },
]
const DEMOGRAPHIC_FIELDS = {
  age: 'VOCAAgeatTimeofVictimization',
  race: 'VOCARaceEthnicity',
  victim: 'VOCAVictimizationType',
  special: 'SpecialClassification',
}
const programColumn = { key: 'Program', label: 'Program' }
const numberColumn = (key: string, label: string): QuarterlyColumn => ({ key, label, numeric: true })

type Enrollment = { row: ReportRow; id: string; client: string; scope: string; start: number | null; end: number | null; validDates: boolean }
type Service = { row: ReportRow; id: string; enrollment: Enrollment; day: number; minutes: number | null }
type Participant = { client: string; enrollments: Enrollment[]; requests: Enrollment[]; services: Service[] }
type Scope = { name: string; people: Map<string, Participant>; services: Service[] }

const normalized = (value: string) => value.toLowerCase()
const isVoca = (row: ReportRow) => normalized(text(row, 'Funder')) === 'voca'
const byEnrollment = (a: Enrollment, b: Enrollment) => (a.start ?? Number.MAX_SAFE_INTEGER) - (b.start ?? Number.MAX_SAFE_INTEGER) || a.id.localeCompare(b.id)
const byService = (a: Service, b: Service) => a.day - b.day || a.id.localeCompare(b.id)
const values = (value: string) => [...new Map(value.split(/[|;]/).map((part) => part.trim()).filter(Boolean).map((label) => [normalized(label), label])).values()]
const unknownChoice = (value: string) => !value || /^(not reported|not tracked|unknown|unknown\s*\/\s*not reported|--please select--)$/i.test(value)
const numericChoice = (value: string) => /^\d+$/.test(value)
const victimLabels = new Map(VICTIM_TYPES.map((label) => [normalized(label), label]))
// The original RDL's assault label omitted its last parenthesis.
victimLabels.set('adult physical assault (includes aggravated and simple assault', VICTIM_TYPES[0])

function unavailable(input: QuarterlyInput, ...sources: string[]): string | undefined {
  const issues = sources.map((source) => {
    const table = source.split('.')[0]
    return input.snapshot.unavailable[table] || input.snapshot.unavailableFields?.[source] ||
      (!input.snapshot.tables[table] ? `${table} was not available for this report.` : '')
  }).filter(Boolean)
  return [...new Set(issues)].join(' ') || undefined
}

function addSection(
  result: QuarterlyCalculation, id: string, title: string, tab: QuarterlySection['tab'],
  columns: QuarterlyColumn[], rows: ReportRow[], description?: string, issue?: string,
) {
  result.sections.push({ id, title, tab, columns, rows: issue ? [] : rows, description, unavailable: issue })
}

function addDownload(result: QuarterlyCalculation, id: string, title: string, description: string, rows: ReportRow[], issue?: string) {
  const download: QuarterlyDownload = { id, title, description, rows: issue ? [] : rows, unavailable: issue }
  result.downloads.push(download)
  return id
}

function sourceScope(input: QuarterlyInput, enrollment: ReportRow): string {
  const program = programName(enrollment)
  if (input.family === 'sage') {
    if (SHELTERS.has(program)) return 'DV Shelter'
    return SAGE_PROGRAMS.includes(program) && program !== 'DV Shelter' ? program : ''
  }
  if (normalized(text(enrollment, 'ProjectType')) === 'transitional housing') return ''
  return VOCA_PROGRAMS.includes(program) ? program : ''
}

function toMinutes(row: ReportRow): number | null {
  const value = text(row, 'Minutes')
  const minutes = Number(value)
  return value && Number.isFinite(minutes) && minutes >= 0 ? minutes : null
}

function scopesFor(input: QuarterlyInput, through: number, start: number, coreIssue: string | undefined, warnings: string[]) {
  const { enrollments, enrollmentClients, sourceEnrollments } = buildQuarterlyContext(input)
  const names = input.family === 'sage' ? SAGE_PROGRAMS : VOCA_PROGRAMS
  const scopes = new Map([TOTAL, ...names].map((name): [string, Scope] => [name, { name, people: new Map(), services: [] }]))
  const eligible = new Map<string, Enrollment>()
  if (coreIssue) return [...scopes.values()]

  function participant(scope: Scope, client: string) {
    const existing = scope.people.get(client)
    if (existing) return existing
    const created: Participant = { client, enrollments: [], requests: [], services: [] }
    scope.people.set(client, created)
    return created
  }

  let undatedRequests = 0
  for (const [id, row] of enrollments) {
    const client = enrollmentClients.get(id), scope = sourceScope(input, row)
    if (!client || !scope) continue
    const begins = reportDay(text(row, 'ServiceStartDate'))
    const endText = text(row, 'ServiceEndDate'), end = reportDay(endText)
    const validDates = begins !== null && (!endText || (end !== null && end >= begins))
    const enrollment: Enrollment = { row, id, client, scope, start: begins, end, validDates }
    eligible.set(id, enrollment)
    const requests = isVoca(row) && begins !== null && begins >= start && begins <= through
    if (isVoca(row) && begins === null) undatedRequests++
    for (const name of [TOTAL, scope]) {
      const person = participant(scopes.get(name)!, client)
      person.enrollments.push(enrollment)
      if (requests) person.requests.push(enrollment)
    }
  }

  let undatedServices = 0, unlinkedServices = 0, mismatches = 0
  const seen = new Set<string>()
  for (const row of input.snapshot.tables.Services ?? []) {
    if (!isVoca(row)) continue
    const day = reportDay(text(row, 'DateofService'))
    if (day === null) {
      undatedServices++
      continue
    }
    if (day < start || day > through) continue
    const id = rowId(row), parent = sourceEnrollments.get(id)
    if (!id || !parent) {
      unlinkedServices++
      continue
    }
    const enrollment = eligible.get(parent)
    if (!enrollment || seen.has(id)) continue
    seen.add(id)
    const service = { row, id, enrollment, day, minutes: toMinutes(row) }
    if (!isVoca(enrollment.row)) mismatches++
    for (const name of [TOTAL, enrollment.scope]) {
      const scope = scopes.get(name)!
      scope.services.push(service)
      participant(scope, enrollment.client).services.push(service)
    }
  }
  if (undatedRequests) warnings.push(`${undatedRequests} VOCA enrollment(s) have no valid start date for requesting counts.`)
  if (undatedServices) warnings.push(`${undatedServices} VOCA service record(s) have no valid service date for the selected quarter.`)
  if (unlinkedServices) warnings.push(`${unlinkedServices} in-period VOCA service record(s) have no verified enrollment/client link.`)
  if (mismatches) warnings.push(`${mismatches} VOCA service record(s) were counted under enrollments with blank or different funding.`)
  for (const scope of scopes.values()) {
    scope.services.sort(byService)
    for (const [client, person] of scope.people) {
      if (!person.requests.length && !person.services.length) {
        scope.people.delete(client)
        continue
      }
      person.enrollments.sort(byEnrollment)
      person.requests.sort(byEnrollment)
      person.services.sort(byService)
    }
  }
  return [...scopes.values()]
}

function enrollmentState(person: Participant, start: number, yearStart: number): { name: string; evidence?: Enrollment } {
  const linked = new Set(person.services.map((service) => service.enrollment.id))
  // An unfunded prior enrollment matters when it was open across the reset.
  const activeAtReset = person.enrollments.find(({ validDates, start: opened, end }) =>
    validDates && opened !== null && opened < yearStart && (end === null || end >= yearStart),
  )
  if (activeAtReset) return { name: 'Continuing', evidence: activeAtReset }
  const fundedHistory = person.enrollments.filter((enrollment) => isVoca(enrollment.row) || linked.has(enrollment.id))
  const earliest = fundedHistory.find(({ validDates, start: opened }) => validDates && opened !== null && opened >= yearStart && opened <= person.services[0].day)
  if (fundedHistory.some(({ validDates, start: opened }) => !validDates && (opened === null || opened <= person.services[0].day))) return { name: 'Unknown' }
  if (earliest && earliest.start !== null) {
    return { name: earliest.start < start ? 'Continuing' : 'New', evidence: earliest }
  }
  return { name: 'Unknown' }
}

function cohortSections(input: QuarterlyInput, result: QuarterlyCalculation, scopes: Scope[], start: number, yearStart: number, issue?: string) {
  const context = buildQuarterlyContext(input)
  const requested: ReportRow[] = [], received: ReportRow[] = [], statusAudit: ReportRow[] = [], rows: ReportRow[] = []
  const voca = input.family === 'voca'
  const anonymousIssue = unavailable(input, 'Client_Profile.NameDataQuality')
  const statusIssue = unavailable(input, 'ProgramEnrollment.ServiceEndDate')
  for (const scope of scopes) {
    const row = { Program: scope.name, Requesting: scope.people.size, Receiving: 0, New: 0, Continuing: 0, StatusUnknown: 0, Anonymous: 0, AnonymousUnknown: 0, FundingMismatchServices: 0 }
    for (const person of scope.people.values()) {
      const requestCountKey = `${scope.name}|Requesting|${person.client}`
      person.requests.forEach((enrollment, index) => requested.push(sourceRecord(input, enrollment.row, 'ProgramEnrollment', 'Requesting', Number(index === 0), {
        ReportingProgram: scope.name, CountKey: requestCountKey, InclusionReason: 'VOCA enrollment started in the selected quarter',
      })))
      person.services.forEach((service, index) => {
        const mismatch = !isVoca(service.enrollment.row)
        const extra = { ReportingProgram: scope.name, FundingMismatch: mismatch, InclusionReason: 'In-period VOCA-funded service' }
        requested.push(sourceRecord(input, service.row, 'Services', 'Requesting', Number(!person.requests.length && index === 0), { ...extra, CountKey: requestCountKey }))
        received.push(sourceRecord(input, service.row, 'Services', 'Receiving', Number(index === 0), {
          ...extra, CountKey: `${scope.name}|Receiving|${person.client}`,
        }))
        row.FundingMismatchServices += Number(mismatch)
      })
      if (!person.services.length) continue
      row.Receiving++
      if (!voca) continue

      const client = context.clients.get(person.client)!
      const ndq = text(client, 'NameDataQuality'), anonymous = normalized(ndq) === 'anonymous profile'
      if (!anonymousIssue && anonymous) row.Anonymous++
      if (!anonymousIssue && !anonymous && (unknownChoice(ndq) || numericChoice(ndq))) row.AnonymousUnknown++
      const status = statusIssue ? { name: 'Unavailable' } : enrollmentState(person, start, yearStart)
      if (status.name === 'New') row.New++
      if (status.name === 'Continuing') row.Continuing++
      if (status.name === 'Unknown') row.StatusUnknown++
      statusAudit.push(sourceRecord(input, person.services[0].row, 'Services', 'Receiving client status', 1, {
        ReportingProgram: scope.name, CountKey: `${scope.name}|Receiving client status|${person.client}`,
        ClientStatus: status.name, StatusEnrollmentGUID: status.evidence?.id ?? '',
        StatusEnrollmentRecordID: status.evidence ? input.snapshot.displayIds[status.evidence.id] || status.evidence.id : '',
        StatusEnrollmentStart: text(status.evidence?.row, 'ServiceStartDate'),
        StatusEnrollmentEnd: text(status.evidence?.row, 'ServiceEndDate'),
        NameDataQuality: anonymousIssue ? 'Unavailable' : ndq,
        Anonymous: anonymousIssue || (!anonymous && (unknownChoice(ndq) || numericChoice(ndq))) ? null : anonymous,
      }))
    }
    rows.push({ ...row, ...(statusIssue ? { New: null, Continuing: null, StatusUnknown: null } : {}),
      ...(anonymousIssue ? { Anonymous: null, AnonymousUnknown: null } : {}) })
  }

  const prefix = input.family
  const requestDownload = addDownload(result, `${prefix}-requesting-clients`, 'Requesting clients',
    'Sources for each period client. Sum Contribution within the relevant reporting program. Service evidence can support an enrollment contribution.', requested, issue)
  const receiveDownload = addDownload(result, `${prefix}-receiving-clients`, 'Receiving clients',
    'All qualifying period service records. Sum Contribution within the relevant reporting program for distinct clients.', received, issue)
  const statusDownload = voca ? addDownload(result, 'voca-client-status', 'Receiving client status',
    'One receiving client per reporting program, with the first qualifying service and enrollment or profile evidence for the status values.', statusAudit, issue) : undefined
  const agency = rows[0]
  result.metrics.push(
    { label: 'Requesting services', value: issue ? null : Number(agency.Requesting), detail: 'Distinct clients with a quarter VOCA enrollment start or a quarter VOCA service.', download: requestDownload },
    { label: 'Receiving services', value: issue ? null : Number(agency.Receiving), detail: 'Distinct clients with a quarter VOCA service.', download: receiveDownload },
  )
  if (voca) {
    result.metrics.push(
      { label: 'New recipients', value: issue || statusIssue ? null : Number(agency.New), detail: statusIssue || 'Opened for the first time this fiscal year and in this quarter.', download: statusDownload },
      { label: 'Continuing recipients', value: issue || statusIssue ? null : Number(agency.Continuing), detail: statusIssue || 'Open across October 1 or first opened earlier in this fiscal year.', download: statusDownload },
      { label: 'Anonymous recipients', value: issue || anonymousIssue ? null : Number(agency.Anonymous), detail: anonymousIssue || 'Client Profile Name Data Quality explicitly marks the profile anonymous.', download: statusDownload },
    )
    if (!issue && !statusIssue && Number(agency.StatusUnknown)) result.warnings.push(`${agency.StatusUnknown} receiving client(s) have no verifiable new or continuing status from enrollment dates.`)
    if (!issue && !anonymousIssue && Number(agency.AnonymousUnknown)) result.warnings.push(`${agency.AnonymousUnknown} receiving client(s) have unknown name data quality.`)
  }
  const columns = [programColumn, numberColumn('Requesting', 'Requesting'), numberColumn('Receiving', 'Receiving')]
  if (voca) columns.push(numberColumn('New', 'New'), numberColumn('Continuing', 'Continuing'), numberColumn('StatusUnknown', 'Unknown status'), numberColumn('Anonymous', 'Anonymous'), numberColumn('AnonymousUnknown', 'Unknown name data quality'))
  columns.push(numberColumn('FundingMismatchServices', 'Services with enrollment funding mismatch'))
  addSection(result, `${prefix}-cohort`, 'Requesting and receiving services', 'clients', columns, rows,
    'Agency totals count each client independently of program subtotals.', issue)
}

type ServiceGroup = { category: string; label: string; services: Service[] }

function tallyServices(input: QuarterlyInput, scope: Scope, groups: ServiceGroup[], minuteIssue: string | undefined, audit: ReportRow[], unit: string) {
  return groups.map(({ category, label, services }) => {
    const recipients = new Set<string>()
    let minutes = 0, missing = 0
    for (const service of services) {
      const client = service.enrollment.client, first = !recipients.has(client)
      recipients.add(client)
      if (service.minutes === null) missing++
      else minutes += service.minutes
      audit.push(sourceRecord(input, service.row, 'Services', unit, 1, {
        ReportingProgram: scope.name, Category: category, Classification: label,
        CountKey: `${scope.name}|${category}|${label}|${service.id}`,
        RecipientKey: `${scope.name}|${category}|${label}|${client}`,
        RecipientContribution: Number(first), Minutes: minuteIssue ? null : service.minutes,
        Hours: minuteIssue || service.minutes === null ? null : service.minutes / 60,
        Service: text(service.row, 'Service'), ServiceCategory: text(service.row, 'ServiceCategory'),
      }))
    }
    const hasRecordedTime = !minuteIssue && (!services.length || missing < services.length)
    return { Program: scope.name, Category: category, Classification: label, Recipients: recipients.size,
      Occurrences: services.length, Minutes: hasRecordedTime ? minutes : null,
      Hours: hasRecordedTime ? minutes / 60 : null, MissingMinutes: minuteIssue ? null : missing }
  })
}

const hoursColumns = [
  numberColumn('Recipients', 'Distinct recipients'), numberColumn('Occurrences', 'Service records'),
  numberColumn('Minutes', 'Recorded minutes'), numberColumn('Hours', 'Recorded hours'),
  numberColumn('MissingMinutes', 'Records without minutes'),
]

function sageServices(input: QuarterlyInput, result: QuarterlyCalculation, scopes: Scope[], issue?: string) {
  const serviceIssue = issue || unavailable(input, 'Services.Service')
  const safetyIssue = serviceIssue || unavailable(input, 'ProgramEnrollment.ClientType')
  const categoryIssue = issue || unavailable(input, 'Services.ServiceCategory')
  const minuteIssue = unavailable(input, 'Services.Minutes')
  const safety: ReportRow[] = [], counseling: ReportRow[] = [], categories: ReportRow[] = []
  const safetyAudit: ReportRow[] = [], counselingAudit: ReportRow[] = [], categoryAudit: ReportRow[] = []
  const namedHours: ReportRow[] = [], namedAudit: ReportRow[] = []
  const classificationIssue = serviceIssue || categoryIssue
  let typeConflicts = 0
  for (const scope of scopes) {
    const safetyRow = { Program: scope.name, Adult: 0, Child: 0, Unknown: 0 }
    const counselingRow = { Program: scope.name, Recipients: 0 }
    const categoryGroups = new Map<string, ServiceGroup>()
    const namedGroups = new Map(sageClasses.map(label => [label, { category: 'SAGE service hours', label, services: [] as Service[] }]))
    const safetyClients = new Map<string, Service[]>(), counselingClients = new Set<string>()
    for (const service of scope.services) {
      const label = normalized(text(service.row, 'Service')), client = service.enrollment.client
      if (!classificationIssue) namedGroups.get(sageHourClass(service.row))!.services.push(service)
      if (!safetyIssue && SAFETY_SERVICES.has(label)) {
        const records = safetyClients.get(client) ?? []
        records.push(service)
        safetyClients.set(client, records)
      }
      if (!serviceIssue && COUNSELING_SERVICES.has(label)) {
        const first = !counselingClients.has(client)
        counselingClients.add(client)
        counselingAudit.push(sourceRecord(input, service.row, 'Services', 'Individual counseling', Number(first), {
          ReportingProgram: scope.name, CountKey: `${scope.name}|Counseling|${client}`, Service: text(service.row, 'Service'),
        }))
      }
      if (!categoryIssue) {
        const category = text(service.row, 'ServiceCategory') || UNKNOWN
        const group = categoryGroups.get(category) ?? { category, label: 'Category total', services: [] }
        group.services.push(service)
        categoryGroups.set(category, group)
      }
    }
    for (const [client, records] of safetyClients) {
      const type = (service: Service) => normalized(text(service.enrollment.row, 'ClientType'))
      const typed = records.find((service) => ['adult', 'child'].includes(type(service)))
      const clientType = typed && type(typed) === 'adult' ? 'Adult' : typed ? 'Child' : 'Unknown'
      const conflict = !!typed && records.some((service) => ['adult', 'child'].includes(type(service)) && type(service) !== type(typed))
      if (scope.name === TOTAL && conflict) typeConflicts++
      safetyRow[clientType]++
      for (const service of records) safetyAudit.push(sourceRecord(input, service.row, 'Services', 'Safety planning', Number(service === (typed ?? records[0])), {
        ReportingProgram: scope.name, CountKey: `${scope.name}|Safety planning|${client}`,
        ClientType: clientType, SourceClientType: text(service.enrollment.row, 'ClientType'), ClientTypeConflict: conflict,
        Service: text(service.row, 'Service'),
      }))
    }
    if (!classificationIssue) namedHours.push(...tallyServices(input, scope, [...namedGroups.values()], minuteIssue, namedAudit, 'SAGE service hours'))
    safety.push(safetyRow)
    counselingRow.Recipients = counselingClients.size
    counseling.push(counselingRow)
    categories.push(...tallyServices(input, scope, [
      { category: 'All service categories', label: 'Recorded time', services: scope.services },
      ...[...categoryGroups.values()].sort((a, b) => a.category.localeCompare(b.category)),
    ], minuteIssue, categoryAudit, 'SAGE service category time'))
  }

  const safetyDownload = addDownload(result, 'sage-safety-planning-services', 'Safety planning service records',
    'Physical and emotional safety-planning service records with a single contribution per reporting program and client.', safetyAudit, safetyIssue)
  const counselingDownload = addDownload(result, 'sage-individual-counseling-services', 'Individual counseling service records',
    'Individual counseling service records with a single contribution per reporting program and client.', counselingAudit, serviceIssue)
  addDownload(result, 'sage-service-category-time', 'Service-category time records',
    'VOCA-funded service records and recorded minutes by current category. Use All service categories for total time.', categoryAudit, categoryIssue)
  const namedDownload = addDownload(result, 'sage-classified-service-hours', 'Case management, advocacy and review records',
    'Each VOCA-funded service contributes to one classification within each reporting scope. Use Agency total for the unduplicated service list.', namedAudit, classificationIssue)
  result.metrics.push(
    { label: 'Adults receiving safety planning', value: safetyIssue ? null : Number(safety[0].Adult), detail: safetyIssue || 'Physical or emotional safety-planning services.', download: safetyDownload },
    { label: 'Children receiving safety planning', value: safetyIssue ? null : Number(safety[0].Child), detail: safetyIssue || 'Physical or emotional safety-planning services.', download: safetyDownload },
    { label: 'Individual counseling recipients', value: serviceIssue ? null : Number(counseling[0].Recipients), detail: serviceIssue || 'Distinct clients receiving individual counseling.', download: counselingDownload },
  )
  const agencyHours = namedHours.filter(row => row.Program === TOTAL)
  for (const group of sageClasses.slice(0, 2)) {
    const row = agencyHours.find(r => r.Classification === group)
    result.metrics.push({ label: group + ' hours', value: row?.Hours == null ? null : Number(row.Hours),
      detail: classificationIssue || minuteIssue || 'Recorded minutes from classified VOCA-funded services, divided by 60.', download: namedDownload })
  }
  const reviewCount = Number(agencyHours.find(row => row.Classification === 'Needs review')?.Occurrences || 0)
  if (reviewCount) result.warnings.push(`${reviewCount} VOCA-funded service record(s) have competing, missing or unmapped SAGE service labels. Review their recorded hours separately.`)
  if (Number(safety[0].Unknown)) result.warnings.push(`${safety[0].Unknown} safety-planning client(s) have unknown enrollment Client Type.`)
  if (typeConflicts) result.warnings.push(`${typeConflicts} safety-planning client(s) had conflicting Client Types. The earliest qualifying service with a known type determined the agency count.`)
  if (minuteIssue) result.warnings.push(minuteIssue)
  else if (scopes[0].services.some((service) => service.minutes === null)) result.warnings.push('Some SAGE service records have no valid minutes. Recorded hours omit those minutes.')
  addSection(result, 'sage-safety-planning', 'Safety planning recipients', 'services',
    [programColumn, numberColumn('Adult', 'Adults'), numberColumn('Child', 'Children'), numberColumn('Unknown', 'Unknown client type')],
    safety, 'Each client contributes once per reporting program, using the earliest qualifying service with a known enrollment Client Type.', safetyIssue)
  addSection(result, 'sage-counseling', 'Individual counseling recipients', 'services',
    [programColumn, numberColumn('Recipients', 'Distinct recipients')], counseling, undefined, serviceIssue)
  addSection(result, 'sage-named-hours', 'Case management and advocacy hours', 'services',
    [programColumn, { key: 'Classification', label: 'Classification' }, ...hoursColumns], namedHours,
    'Each service contributes once per reporting scope. Needs review holds ambiguous or unrecognized labels. Recorded hours use only valid minutes.', classificationIssue)
  addSection(result, 'sage-service-category-hours', 'Recorded hours by service category', 'services',
    [programColumn, { key: 'Category', label: 'Service category' }, ...hoursColumns], categories,
    'Current service categories for review. Recorded time includes rows with valid minutes.', categoryIssue)
}

function vocaDemographics(input: QuarterlyInput, result: QuarterlyCalculation, scopes: Scope[], through: number, issue?: string) {
  const demographicIssue = issue || unavailable(input, 'VOCAForm', 'VOCAForm.CreationDate')
  const fieldIssues = Object.fromEntries(Object.entries(DEMOGRAPHIC_FIELDS).map(([key, field]) => [key, unavailable(input, `VOCAForm.${field}`)]))
  const context = buildQuarterlyContext(input)
  const formsByEnrollment = new Map<string, ReportRow[]>()
  let unusableDate = 0, missingForms = 0, conflictingForms = 0, unsupportedVictimValues = 0
  if (!demographicIssue) for (const form of input.snapshot.tables.VOCAForm ?? []) {
    const enrollment = context.sourceEnrollments.get(rowId(form)), date = reportDay(text(form, 'CreationDate'))
    if (!enrollment) continue
    if (date === null) {
      unusableDate++
      continue
    }
    if (date > through) continue
    const forms = formsByEnrollment.get(enrollment) ?? []
    forms.push(form)
    formsByEnrollment.set(enrollment, forms)
  }
  const audit: ReportRow[] = [], demographics: ReportRow[] = [], victimization: ReportRow[] = [], special: ReportRow[] = []
  const signature = (form: ReportRow) => Object.values(DEMOGRAPHIC_FIELDS).map((field) => values(text(form, field)).map(normalized).sort().join('|')).join('||')
  for (const scope of scopes) {
    if (demographicIssue) break
    const counts = new Map<string, Map<string, number>>()
    function tally(dimension: string, labels: string[]) {
      const entries = counts.get(dimension) ?? new Map()
      for (const label of labels) entries.set(label, (entries.get(label) ?? 0) + 1)
      counts.set(dimension, entries)
    }
    for (const person of scope.people.values()) {
      if (!person.services.length) continue
      const parents = new Set(person.services.map((service) => service.enrollment.id))
      const forms = [...parents].flatMap((id) => formsByEnrollment.get(id) ?? [])
      forms.sort((a, b) => reportDay(text(b, 'CreationDate'))! - reportDay(text(a, 'CreationDate'))! || rowId(a).localeCompare(rowId(b)))
      const form = forms[0], conflict = new Set(forms.map(signature)).size > 1
      if (scope.name === TOTAL) {
        missingForms += Number(!form)
        conflictingForms += Number(conflict)
      }
      const single = (field: 'age' | 'race') => {
        if (fieldIssues[field]) return 'Unavailable'
        const value = text(form, DEMOGRAPHIC_FIELDS[field])
        return unknownChoice(value) || numericChoice(value) ? UNKNOWN : value
      }
      const age = single('age'), race = single('race')
      const victimValues = values(text(form, DEMOGRAPHIC_FIELDS.victim))
      const victimTypes = [...new Set(victimValues.flatMap((label) => {
        const valid = victimLabels.get(normalized(label))
        return valid ? [valid] : []
      }))]
      const unclassified = victimValues.filter((label) => !victimLabels.has(normalized(label)) && !unknownChoice(label))
      if (scope.name === TOTAL && unclassified.length && !fieldIssues.victim) unsupportedVictimValues++
      const specialTypes = values(text(form, DEMOGRAPHIC_FIELDS.special)).filter((label) => !unknownChoice(label) && !numericChoice(label))
      if (!fieldIssues.age) tally('Age at victimization', [age])
      if (!fieldIssues.race) tally('Race / ethnicity', [race])
      if (!fieldIssues.victim) {
        tally('Victimization type', victimTypes.length ? victimTypes : [UNKNOWN])
        if (victimTypes.length > 1) tally('Multiple victimizations', ['Multiple victimizations'])
      }
      if (!fieldIssues.special) tally('Special classification', specialTypes.length ? specialTypes : [UNKNOWN])
      const evidence = form || person.services[0].row, formId = rowId(form)
      audit.push(sourceRecord(input, evidence, form ? 'VOCAForm' : 'Services', 'VOCA receiving client demographics', 1, {
        ReportingProgram: scope.name, CountKey: `${scope.name}|Demographics|${person.client}`,
        FormGUID: formId, FormRecordID: formId ? input.snapshot.displayIds[formId] || formId : '',
        FormDate: text(form, 'CreationDate'), AgeAtVictimization: age, RaceEthnicity: race,
        VictimizationTypes: fieldIssues.victim ? 'Unavailable' : victimTypes.join('|') || UNKNOWN,
        MultipleVictimizations: fieldIssues.victim ? null : victimTypes.length > 1,
        SpecialClassifications: fieldIssues.special ? 'Unavailable' : specialTypes.join('|') || UNKNOWN,
        QualifyingForms: forms.length, ConflictingForms: conflict,
        InclusionReason: form ? 'Latest qualifying VOCA form' : 'Receiving client with no qualifying VOCA form',
      }))
    }
    function append(target: ReportRow[], dimension: string, fieldIssue?: string) {
      if (fieldIssue) {
        target.push({ Program: scope.name, Dimension: dimension, Category: 'Unavailable', Clients: null })
        return
      }
      const entries = counts.get(dimension)
      if (!entries?.size) target.push({ Program: scope.name, Dimension: dimension, Category: dimension === 'Multiple victimizations' ? dimension : UNKNOWN, Clients: 0 })
      else for (const [Category, Clients] of [...entries].sort(([a], [b]) => a.localeCompare(b))) target.push({ Program: scope.name, Dimension: dimension, Category, Clients })
    }
    append(demographics, 'Age at victimization', fieldIssues.age)
    append(demographics, 'Race / ethnicity', fieldIssues.race)
    append(victimization, 'Victimization type', fieldIssues.victim)
    append(victimization, 'Multiple victimizations', fieldIssues.victim)
    append(special, 'Special classification', fieldIssues.special)
  }
  if (missingForms) result.warnings.push(`${missingForms} receiving client(s) have no qualifying VOCA form. Available demographic fields report those clients as unknown.`)
  if (conflictingForms) result.warnings.push(`${conflictingForms} receiving client(s) have conflicting eligible VOCA forms. The latest form determines the agency count.`)
  if (unusableDate) result.warnings.push(`${unusableDate} linked VOCA form(s) have no valid creation date for historical selection.`)
  if (unsupportedVictimValues) result.warnings.push(`${unsupportedVictimValues} receiving client(s) have VOCA victimization values outside the supported current or historical victimization choices.`)
  if (!demographicIssue) for (const fieldIssue of Object.values(fieldIssues)) if (fieldIssue) result.warnings.push(fieldIssue)

  const columns = [programColumn, { key: 'Dimension', label: 'Measure' }, { key: 'Category', label: 'Category' }, numberColumn('Clients', 'Distinct clients')]
  addSection(result, 'voca-demographics', 'Receiving client demographics', 'clients', columns, demographics,
    'Age and race / ethnicity come from the selected VOCA form.', demographicIssue || (fieldIssues.age && fieldIssues.race) || undefined)
  addSection(result, 'voca-victimization', 'Victimization types', 'clients', columns, victimization,
    'Multiple victimizations requires at least two supported victimization types. Clients can contribute to more than one type.', demographicIssue || fieldIssues.victim)
  addSection(result, 'voca-special-classifications', 'Special classifications', 'clients', columns, special,
    'Clients can contribute to more than one classification.', demographicIssue || fieldIssues.special)
  addSection(result, 'voca-gender-identity', 'Gender identity', 'clients', columns, [], undefined,
    'A gender identity field on the current VOCA form could not be verified.')
  addDownload(result, 'voca-receiving-demographics', 'VOCA receiving demographics',
    'One counted client per reporting program with the qualifying form identifiers and reported choices.', audit, demographicIssue)
}

function vocaCompensation(input: QuarterlyInput, result: QuarterlyCalculation, scopes: Scope[], issue?: string) {
  const compensationIssue = issue || unavailable(input, 'ProgramEnrollment.VictimCompensation')
  const rows: ReportRow[] = [], audit: ReportRow[] = []
  for (const scope of scopes) {
    const row = { Program: scope.name, Information: 0, Qualified: 0, NotQualified: 0, Unknown: 0 }
    if (!compensationIssue) for (const person of scope.people.values()) {
      const linked = new Map<string, Service>()
      const requests = new Map(person.requests.map((enrollment) => [enrollment.id, enrollment]))
      const byId = new Map(requests)
      for (const service of person.services) {
        if (!linked.has(service.enrollment.id)) linked.set(service.enrollment.id, service)
        byId.set(service.enrollment.id, service.enrollment)
      }
      const sources = [...byId.values()].map((enrollment) => ({ enrollment, choices: values(text(enrollment.row, 'VictimCompensation')).map(normalized) }))
      function append(enrollment: Enrollment, key: string, label: string, index: number) {
        const service = linked.get(enrollment.id), request = requests.has(enrollment.id)
        audit.push(sourceRecord(input, enrollment.row, 'ProgramEnrollment', label, Number(index === 0), {
          ReportingProgram: scope.name, CountKey: `${scope.name}|${key}|${person.client}`,
          VictimCompensation: text(enrollment.row, 'VictimCompensation'),
          QualifyingDate: request ? text(enrollment.row, 'ServiceStartDate') : service ? reportDate(service.day) : '',
          QualifyingServiceGUID: service?.id ?? '', QualifyingServiceDate: service ? reportDate(service.day) : '',
          InclusionReason: request ? 'VOCA enrollment started in the selected quarter' : 'Enrollment of an in-period VOCA-funded service',
        }))
      }
      let recognized = false
      for (const measure of COMPENSATION_MEASURES) {
        const matching = sources.filter(({ choices }) => choices.includes(normalized(measure.label)))
        recognized ||= matching.length > 0
        row[measure.key] += Number(matching.length > 0)
        matching.forEach(({ enrollment }, index) => append(enrollment, measure.key, measure.label, index))
      }
      if (!recognized && !sources.some(({ choices }) => choices.includes('n/a'))) {
        row.Unknown++
        sources.forEach(({ enrollment }, index) => append(enrollment, 'Unknown', 'Unknown compensation status', index))
      }
    }
    rows.push(row)
  }
  const download = addDownload(result, 'voca-compensation-enrollments', 'Victim compensation enrollment records',
    'Explicit information and qualification selections from enrollments that qualify through a request or VOCA service.', audit, compensationIssue)
  result.metrics.push({ label: 'Received compensation information', value: compensationIssue ? null : Number(rows[0].Information),
    detail: compensationIssue || 'The qualifying enrollment explicitly records that staff provided compensation information.', download })
  addSection(result, 'voca-compensation', 'Victim compensation', 'services',
    [programColumn, numberColumn('Information', 'Information provided'), numberColumn('Qualified', 'Qualified'), numberColumn('NotQualified', 'Not qualified'), numberColumn('Unknown', 'Unknown')],
    rows, 'Selections describe distinct measures and can overlap. A qualifying in-period service can supply enrollment evidence.', compensationIssue)
}

function vocaDirectServices(input: QuarterlyInput, result: QuarterlyCalculation, scopes: Scope[], issue?: string) {
  const panelIssue = issue || unavailable(input, 'Services.DirectServiceCategories')
  const minuteIssue = unavailable(input, 'Services.Minutes')
  const missingFields = new Map(DIRECT_PANELS.map(({ field }) => [field, unavailable(input, `Services.${field}`)]))
  const rows: ReportRow[] = [], fundedTime: ReportRow[] = [], directAudit: ReportRow[] = [], timeAudit: ReportRow[] = []
  let unknownCategories = 0
  for (const scope of scopes) {
    if (!issue) fundedTime.push(...tallyServices(input, scope, [
      { category: 'All funded services', label: 'Total', services: scope.services },
    ], minuteIssue, timeAudit, 'VOCA-funded service time'))
    if (panelIssue) continue
    const groups = new Map<string, ServiceGroup>()
    const add = (category: string, label: string, service?: Service) => {
      const key = `${category}|${label}`, group = groups.get(key) ?? { category, label, services: [] }
      if (service) group.services.push(service)
      groups.set(key, group)
    }
    const classified: Service[] = []
    for (const { label } of DIRECT_PANELS) add(label, 'Category total')
    for (const service of scope.services) {
      const labels = values(text(service.row, 'DirectServiceCategories')).map(normalized)
      const panels = DIRECT_PANELS.filter((panel) => labels.includes(normalized(panel.label)) || panel.aliases.some((alias) => labels.includes(alias)))
      if (panels.length) classified.push(service)
      else {
        if (scope.name === TOTAL) unknownCategories++
        add(UNKNOWN, 'Category total', service)
      }
      for (const panel of panels) {
        add(panel.label, 'Category total', service)
        if (missingFields.get(panel.field)) continue
        const choices = values(text(service.row, panel.field)).filter((value) => !unknownChoice(value) && !numericChoice(value))
        for (const label of choices.length ? choices : [UNKNOWN]) add(panel.label, label, service)
      }
    }
    rows.push(...tallyServices(input, scope, [
      { category: 'All classified direct services', label: 'Total', services: classified },
      ...[...groups.values()].sort((a, b) => a.category.localeCompare(b.category) || a.label.localeCompare(b.label)),
    ], minuteIssue, directAudit, 'VOCA direct service'))
    for (const { label, field } of DIRECT_PANELS) if (missingFields.get(field)) {
      rows.push({ Program: scope.name, Category: label, Classification: 'Subcategory data unavailable', Recipients: null, Occurrences: null, Minutes: null, Hours: null, MissingMinutes: null })
    }
  }
  if (unknownCategories) result.warnings.push(`${unknownCategories} VOCA service record(s) have no recognized VOCA Direct Service category. They remain in receiving and funded service-time counts.`)
  if (!panelIssue) for (const fieldIssue of missingFields.values()) if (fieldIssue) result.warnings.push(fieldIssue)
  if (minuteIssue) result.warnings.push(minuteIssue)
  else if (scopes[0].services.some((service) => service.minutes === null)) result.warnings.push('Some VOCA services have no valid minutes. Recorded hours omit those minutes.')
  const download = addDownload(result, 'voca-direct-service-records', 'VOCA direct-service records',
    'One service record per classification and reporting program. Use the All classified direct services total for deduplicated direct-service time.', directAudit, panelIssue)
  addDownload(result, 'voca-funded-service-time', 'VOCA-funded service time',
    'One service record per reporting program, including any services without a VOCA panel classification. Blank minutes were unavailable.', timeAudit, issue)
  result.metrics.push({ label: 'VOCA-funded service records', value: issue ? null : scopes[0].services.length,
    detail: issue || 'Distinct qualifying VOCA-funded service records, including records without a panel classification.', download: 'voca-funded-service-time' })
  result.metrics.push({ label: 'Classified direct-service records', value: panelIssue ? null : Number(rows[0].Occurrences),
    detail: panelIssue || 'Each record contributes once across all classified direct services.', download })
  addSection(result, 'voca-direct-services', 'VOCA direct services', 'services',
    [programColumn, { key: 'Category', label: 'VOCA panel category' }, { key: 'Classification', label: 'Subcategory' }, ...hoursColumns],
    rows, 'Selected panel categories and subcategories can overlap. Use the classified total for deduplicated counts and recorded time.', panelIssue)
  addSection(result, 'voca-funded-service-hours', 'Recorded time for VOCA-funded services', 'services',
    [programColumn, ...hoursColumns], fundedTime, 'Includes funded services where the VOCA panel classification is missing.', issue)
}

export function calculateQuarterlyVocaSage(input: QuarterlyInput): QuarterlyCalculation {
  if (input.family !== 'voca' && input.family !== 'sage') throw new Error('Expected a VOCA or SAGE report.')
  const start = reportDay(input.period.start), end = reportDay(input.period.end)
  const yearStart = reportDay(input.period.yearStart), asOf = reportDay(input.asOf)
  if (start === null || end === null || yearStart === null || asOf === null || yearStart > start || start > end) throw new Error('Invalid quarterly VOCA/SAGE report dates.')
  const through = Math.min(end, asOf)
  const issue = unavailable(input, 'Client_Profile', 'documents', 'Links', 'ProgramEnrollment', 'ProgramEnrollment.ProjectType',
    'ProgramEnrollment.ServiceStartDate', 'ProgramEnrollment.Funder', 'Services', 'Services.DateofService', 'Services.Funder')
  const result: QuarterlyCalculation = { metrics: [], sections: [], downloads: [], warnings: [], rules: [
    'Receiving requires a VOCA-funded service in the selected quarter, regardless of the enrollment funder. Receiving clients also count as requesting.',
    'Requesting also includes VOCA-funded enrollments starting in the selected quarter. An older enrollment qualifies for requesting when the client receives a quarter VOCA service.',
    'Each program and agency total deduplicates clients at its own reporting grain.',
  ] }
  if (issue) result.warnings.push(issue)
  const scopes = scopesFor(input, through, start, issue, result.warnings)
  cohortSections(input, result, scopes, start, yearStart, issue)
  if (input.family === 'sage') {
    result.rules.push(
      'DV Shelter includes CAAFA Shelter and Faith House. It also includes non-transitional Autumn House.',
      'Safety planning uses the physical and emotional safety-planning service choices. Counseling uses the individual counseling service choice.',
      'Intake, discharge, assessment and FOCUS are case management. Other case-management subcategories include navigation, referral, development, support except general support, care, relocation, coordination, childcare, preparation, interpretation, goal setting, literacy, planning, coaching and protective order assistance.',
      'Self-Advocacy Development counts as case management. Advocacy includes other assistance, general support, advocacy, program information only and remaining identified services. Conflicting or unidentified subcategories are available under Needs review.',
    )
    sageServices(input, result, scopes, issue)
  } else {
    result.rules.push(
      'VOCA covers the six grant programs and excludes Transitional Housing.',
      'A recipient open across October 1 or first opened earlier in the fiscal year is continuing. A first qualifying opening during the report quarter is new.',
      'VOCA demographics use the latest form through the report end or as-of date on an enrollment with a qualifying quarter VOCA service. Same-day ties use the lowest form GUID.',
      'Victim compensation information comes from the explicit enrollment selection. Qualification selections are counted separately.',
    )
    vocaDemographics(input, result, scopes, through, issue)
    vocaCompensation(input, result, scopes, issue)
    vocaDirectServices(input, result, scopes, issue)
  }
  return result
}
