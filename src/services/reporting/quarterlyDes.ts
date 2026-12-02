import { reportDate, reportDay } from '../desDvReport'
import { SERVICE_CATEGORY_OPTIONS, SERVICE_OPTIONS_BY_CATEGORY } from '../services'
import catalog from './legacyReportCatalog.json'
import { NATIVE_DES_DV_ID } from './nativeDesDvPlan'
import { calculateNativeDesDvReport } from './nativeDesDvReport'
import { ageAt, buildQuarterlyContext, calculateReachCalls, inPeriod, programName, QUARTERLY_PROGRAMS, rowId, sourceRecord, text } from './quarterlyShared'
import type { QuarterlyCalculation, QuarterlyColumn, QuarterlyInput, QuarterlySection } from './quarterlyTypes'
import type { LegacyReport, ReportRow } from './reportTypes'

const reach = 'REACH Center'
const dvPrograms = QUARTERLY_PROGRAMS.filter((program) => program !== reach)
const allPrograms = 'All programs (distinct)'
const adultBands = ['18–24', '25–49', '50–59', '60+', 'Unknown adult']
const childBands = ['0–12', '13–17', 'Unknown child']
const unknownAge = 'Unknown age and client type'
const enrollmentTables = ['Client_Profile', 'ProgramEnrollment', 'documents']
const serviceTables = [...enrollmentTables, 'Services', 'Links']
const exhibitE = (catalog.reports as LegacyReport[]).find((report) => report.id === NATIVE_DES_DV_ID)!
const display = (value: unknown) => String(value ?? '').trim()
const lower = (value: unknown) => display(value).toLowerCase()
const ageBand = (age: number | null, group: string) => {
  if (age === null) return group === 'Child' ? 'Unknown child' : group === 'Adult' ? 'Unknown adult' : unknownAge
  if (age < 18) return age < 13 ? '0–12' : '13–17'
  if (age < 25) return '18–24'
  if (age < 50) return '25–49'
  return age < 60 ? '50–59' : '60+'
}

const column = (key: string, label: string, numeric = false): QuarterlyColumn => ({ key, label, numeric })
const programColumn = column('Program', 'Program')
const clientColumn = column('Clients', 'Distinct clients', true)
const inputUnavailable = (input: QuarterlyInput, tables: string[]) => [...new Set(tables.map((table) =>
  input.snapshot.unavailable[table] || (!(table in input.snapshot.tables) ? `${table}: a complete read is unavailable.` : ''),
).filter(Boolean))].join(' ')
const fieldUnavailable = (input: QuarterlyInput, table: string, field: string) => {
  const error = input.snapshot.unavailableFields?.[`${table}.${field}`]
  return error ? `${table}.${field}: ${error}` : ''
}
const nonnegative = (value: unknown) => {
  if ((typeof value !== 'number' && typeof value !== 'string') || !display(value)) return null
  const number = Number(value)
  return Number.isFinite(number) && number >= 0 ? number : null
}
const sum = (rows: ReportRow[], field = 'Contribution') => rows.reduce((total, row) => total + Number(row[field] ?? 0), 0)
const totalIfComplete = (rows: ReportRow[], field: string) =>
  rows.some((row) => row[field] == null) ? null : sum(rows, field)
const values = (value: unknown) => {
  const labels = [...new Set(display(value).split('|').map((label) => label.trim()).filter(Boolean))]
  return labels.length ? labels : ['Unknown / not recorded']
}

type Context = ReturnType<typeof buildQuarterlyContext>
type Flags = (issue: string) => void
type Candidate = { enrollment: ReportRow; client: ReportRow; source: ReportRow; sourceType: 'ProgramEnrollment' | 'Services'; date: string; reason: string }
type Demographic = { key: string; label: string; table: 'Client_Profile' | 'ProgramEnrollment'; field: string }
const demographics: Demographic[] = [
  { key: 'Race', label: 'Race', table: 'Client_Profile', field: 'race' },
  { key: 'Ethnicity', label: 'Ethnicity', table: 'Client_Profile', field: 'ethnicity' },
  { key: 'Gender', label: 'Gender', table: 'Client_Profile', field: 'gender' },
  { key: 'Disability', label: 'Disability', table: 'Client_Profile', field: 'disability' },
  { key: 'PrimaryLanguage', label: 'Primary language', table: 'Client_Profile', field: 'PrimaryLanguage' },
  { key: 'VeteranStatus', label: 'Veteran status', table: 'Client_Profile', field: 'mil_veteran' },
  { key: 'Multiracial', label: 'Multiracial identification', table: 'Client_Profile', field: 'multi_race_ind' },
  { key: 'Victimization', label: 'Victimization type', table: 'ProgramEnrollment', field: 'VictimType' },
  { key: 'AbuseStatus', label: 'Abuse status', table: 'ProgramEnrollment', field: 'AbuseStatus' },
  { key: 'SpecialClassification', label: 'Special classification', table: 'ProgramEnrollment', field: 'ClientSpecialClassification' },
  { key: 'RelationshipToAbuser', label: 'Relationship to abuser', table: 'ProgramEnrollment', field: 'RelationshiptoAbuser' },
  { key: 'DisabilityAssistance', label: 'Disability accommodations received', table: 'ProgramEnrollment', field: 'DisabilityAccommodationsReceived' },
]
const referral: Demographic = { key: 'ReferralSource', label: 'Referral source', table: 'ProgramEnrollment', field: 'HowdidSVHelplineCallerhearaboutus' }

function dvCandidates(ledger: ReportRow[], context: Context, services: Map<string, ReportRow>, transfers: Set<string>, flag: Flags): Candidate[] {
  const accepted: Candidate[] = []
  for (const row of ledger) {
    const sourceId = rowId(row, 'T2_RecordID'), outreach = lower(row.Program_Name) === 'caafa outreach'
    const enrollment = context.enrollments.get(outreach ? context.sourceEnrollments.get(sourceId) ?? '' : sourceId)
    const client = context.clients.get(rowId(row, 'Client_RecordID'))
    const source = outreach ? services.get(sourceId) : enrollment
    if (!enrollment || !client || !source) {
      flag('An Exhibit E ledger entry lacked its original source, enrollment or client GUID.')
      continue
    }
    if (!dvPrograms.some((program) => program === programName(enrollment))) continue
    const date = text(row, 'MonthServed')
    const from = reportDay(text(enrollment, 'ServiceStartDate'))
    const reason = outreach ? 'First qualifying DV Outreach Service in the October fiscal year'
      : transfers.has(sourceId) ? 'Eligible shelter or DVSTOP enrollment accepted after a DV Outreach transfer'
      : from !== null && from < reportDay(date)! ? 'Continuing enrollment at the October reset'
      : 'Eligible shelter or DVSTOP enrollment accepted by the Exhibit E ledger'
    accepted.push({ enrollment, client, source, sourceType: outreach ? 'Services' : 'ProgramEnrollment', date, reason })
  }
  return accepted
}

async function reachCandidates(input: QuarterlyInput, context: Context, end: string, flag: Flags, signal: AbortSignal): Promise<Candidate[]> {
  const reset = input.period.yearStart, priorServices = new Map<string, { date: string; row: ReportRow }>()
  const firstByClient = new Map<string, Candidate>()
  const offer = (clientId: string, candidate: Candidate) => {
    const previous = firstByClient.get(clientId)
    if (!previous || candidate.date < previous.date || (candidate.date === previous.date && (
      (candidate.sourceType === 'ProgramEnrollment' && previous.sourceType === 'Services')
      || (candidate.sourceType === previous.sourceType && rowId(candidate.source) < rowId(previous.source))
    ))) firstByClient.set(clientId, candidate)
  }
  const eligibleEnrollments = new Map<string, { enrollment: ReportRow; client: ReportRow; clientId: string; start: string; end: string }>()
  for (const [id, enrollment] of context.enrollments) {
    if (programName(enrollment) !== reach || !['enrolled', 're-enrolled'].includes(lower(enrollment.EnrollmentStatus))) continue
    const clientId = context.enrollmentClients.get(id) ?? '', client = context.clients.get(clientId)
    const from = reportDay(text(enrollment, 'ServiceStartDate')), rawEnd = text(enrollment, 'ServiceEndDate')
    const to = rawEnd ? reportDay(rawEnd) : null
    if (!client || from === null || (rawEnd && (to === null || to < from))) {
      flag('A REACH enrollment had missing linkage or invalid dates and could not establish served eligibility.')
      continue
    }
    eligibleEnrollments.set(id, { enrollment, client, clientId, start: reportDate(from), end: to === null ? '' : reportDate(to) })
  }
  for (const [index, source] of input.snapshot.tables.Services.entries()) {
    if (index && index % 2000 === 0) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0))
      signal.throwIfAborted()
    }
    const id = context.sourceEnrollments.get(rowId(source)) ?? '', parent = eligibleEnrollments.get(id)
    if (!parent) continue
    const serviceDay = reportDay(text(source, 'DateofService'))
    if (serviceDay === null) continue // Also diagnosed by the period services calculation.
    const date = reportDate(serviceDay)
    if (date < parent.start || (parent.end && date > parent.end)) {
      flag('A linked REACH Service fell outside its enrollment dates and did not establish first-served eligibility.')
      continue
    }
    if (date < reset) {
      const previous = priorServices.get(id)
      if (!previous || previous.date < date || (previous.date === date && rowId(source) < rowId(previous.row))) priorServices.set(id, { row: source, date })
    } else if (date <= end) {
      offer(parent.clientId, { enrollment: parent.enrollment, client: parent.client, source, sourceType: 'Services', date, reason: 'First qualifying REACH Service in the October fiscal year' })
    }
  }
  for (const [id, parent] of eligibleEnrollments) {
    if (parent.start >= reset || (parent.end && parent.end <= reset)) continue
    const source = priorServices.get(id)?.row
    if (source) offer(parent.clientId, { enrollment: parent.enrollment, client: parent.client, source, sourceType: 'ProgramEnrollment', date: reset, reason: 'Active enrollment at the October reset with a verified earlier REACH Service' })
  }
  return [...firstByClient.values()].filter((candidate) => inPeriod(candidate.date, input.period.start, end))
}

function clientRecords(input: QuarterlyInput, candidates: Candidate[], definitions: Demographic[], flag: Flags): ReportRow[] {
  const primary = new Map<string, Candidate>()
  // The only repeated E client key accepted in a quarter is the outreach-to-shelter transfer.
  for (const candidate of candidates) primary.set(rowId(candidate.client, 'document_id'), candidate)
  return candidates.map((candidate) => {
    const { enrollment, client, source, sourceType, date, reason } = candidate
    const carryEvidence = sourceType === 'ProgramEnrollment' && source !== enrollment ? source : undefined
    const clientId = rowId(client, 'document_id'), enrollmentId = rowId(enrollment)
    const program = programName(enrollment), isPrimary = primary.get(clientId) === candidate
    const { age, group } = ageAt(client, enrollment, date), band = ageBand(age, group)
    const reportedType = text(enrollment, 'ClientType')
    const blankBirth = !text(client, 'dob')
    let issue = ''
    if (age === null) issue = blankBirth ? 'No date of birth recorded' : 'Invalid or future date of birth'
    else if (['adult', 'child'].includes(lower(reportedType)) && lower(reportedType) !== lower(group)) issue = 'Date-of-birth age conflicts with Enrollment Client Type'
    if (issue) flag(`${issue}. A valid date-of-birth age takes precedence and classified unknown ages remain in the cohort.`)
    const fields = Object.fromEntries(definitions.map(({ key, table, field }) => [
      key, fieldUnavailable(input, table, field) ? null : text(table === 'Client_Profile' ? client : enrollment, field) || null,
    ]))
    return sourceRecord(input, carryEvidence ? enrollment : source, sourceType, 'Fiscal-year served ledger', Number(isPrimary), {
      ...fields,
      Program: program, ClientGUID: clientId, EnrollmentGUID: enrollmentId, QualifyingDate: date, InclusionReason: reason,
      SourceServiceID: carryEvidence ? rowId(carryEvidence) : sourceType === 'Services' ? rowId(source) : null,
      SourceServiceRecordID: sourceType === 'Services' || carryEvidence ? input.snapshot.displayIds[rowId(source)] || rowId(source) : null,
      SourceServiceDate: sourceType === 'Services' || carryEvidence ? text(source, 'DateofService') : null,
      EnrollmentStatus: text(enrollment, 'EnrollmentStatus'),
      EnrollmentFunder: text(enrollment, 'Funder') || null,
      ServiceFunder: sourceType === 'Services' || carryEvidence ? text(source, 'Funder') || null : null,
      DateOfBirth: text(client, 'dob') || null, AgeAtCount: age, AgeBand: band, AgeGroup: group, EnrollmentClientType: reportedType || null,
      AgeIssue: issue || null, CountKey: `${clientId}|${input.period.yearStart}`, ProgramCountKey: `${clientId}|${program}|${input.period.yearStart}`,
      ProgramContribution: 1, ReportContribution: Number(isPrimary),
    })
  })
}

function groupCount(rows: ReportRow[], field: string, contribution = 'Contribution'): Map<string, number> {
  const groups = new Map<string, number>()
  for (const row of rows) {
    const key = text(row, field)
    groups.set(key, (groups.get(key) ?? 0) + Number(row[contribution] ?? 0))
  }
  return groups
}
function section(output: QuarterlyCalculation, tab: QuarterlySection['tab'], id: string, title: string, columns: QuarterlyColumn[], rows: ReportRow[], unavailable = '', description?: string) {
  output.sections.push({ id, tab, title, columns, rows, ...(unavailable ? { unavailable } : {}), ...(description ? { description } : {}) })
}
function download(output: QuarterlyCalculation, id: string, title: string, description: string, rows: ReportRow[], unavailable = '') {
  output.downloads.push({ id, title, description, rows, ...(unavailable ? { unavailable } : {}) })
}
function metric(output: QuarterlyCalculation, label: string, value: number | null, detail: string, downloadId?: string) {
  output.metrics.push({ label, value, detail, ...(downloadId ? { download: downloadId } : {}) })
}

function addClients(output: QuarterlyCalculation, input: QuarterlyInput, records: ReportRow[], fields: Demographic[], unavailable: string, isSv: boolean) {
  const programs = isSv ? [reach] : dvPrograms
  const primary = records.filter((row) => row.ReportContribution === 1)
  const programCounts = groupCount(records, 'Program', 'ProgramContribution')
  const reportTotal = primary.length
  metric(output, 'Clients counted on fiscal-year served ledger', unavailable ? null : reportTotal, unavailable ||
    'Distinct clients with an accepted October fiscal-year count date within the selected quarter.', 'clients')
  section(output, 'clients', 'clients-by-program', 'Fiscal-year served counts in the quarter', [programColumn, clientColumn],
    unavailable ? [] : [
      ...programs.map((program) => ({ Program: program, Clients: programCounts.get(program) ?? 0 })),
      ...(!isSv ? [{ Program: allPrograms, Clients: reportTotal }] : []),
    ], unavailable, isSv ? 'One count per client per October fiscal year.' : 'Program rows preserve qualifying outreach-to-shelter transfers. The report total counts each client once.')
  const ageColumns = [column('AgeBand', 'Age band'), ...(!isSv ? programs.map((program) => column(program, program, true)) : []), column('Clients', 'Distinct clients', true)]
  const ageCounts = groupCount(primary, 'AgeBand')
  const programAgeCounts = new Map(programs.map((program) => [program, groupCount(records.filter((row) => row.Program === program), 'AgeBand', 'ProgramContribution')]))
  const ageBands = isSv ? adultBands : [...childBands, ...adultBands, unknownAge]
  section(output, 'clients', 'age', isSv ? 'Adult age bands' : 'Age bands', ageColumns,
    unavailable ? [] : ageBands.map((band) => ({
      AgeBand: band, Clients: ageCounts.get(band) ?? 0,
      ...(!isSv ? Object.fromEntries(programs.map((program) => [program, programAgeCounts.get(program)?.get(band) ?? 0])) : {}),
    })), unavailable, 'Age on the accepted ledger count date.')
  if (isSv) {
    const adults = primary.filter((row) => row.AgeGroup === 'Adult').length
    const children = primary.filter((row) => row.AgeGroup === 'Child').length
    const unknown = primary.filter((row) => row.AgeGroup === 'Unknown').length
    section(output, 'clients', 'reach-age-reconciliation', 'REACH age reconciliation', [column('Group', 'Group'), clientColumn],
      unavailable ? [] : [
        { Group: 'Adult age bands', Clients: adults },
        { Group: 'Under 18 with date-of-birth age', Clients: primary.filter((row) => row.AgeGroup === 'Child' && row.AgeAtCount !== null).length },
        { Group: 'Unknown age, Enrollment Client Type is Child', Clients: primary.filter((row) => row.AgeBand === 'Unknown child').length },
        { Group: unknownAge, Clients: unknown },
        { Group: 'All eligible clients on the ledger', Clients: reportTotal },
      ], unavailable, 'Adult bands and the review groups add to the full REACH served count.')
    if (children || unknown) output.warnings.push(`${children} under-18 or Enrollment Child client(s) and ${unknown} client(s) with unclassified age remain in the overall REACH total and can be identified in the client CSV.`)
  }
  const demographicRows: ReportRow[] = []
  const demographicPrograms = isSv ? [] : programs
  if (!unavailable) for (const field of fields) {
    const issue = fieldUnavailable(input, field.table, field.field)
    if (issue) {
      demographicRows.push({ Demographic: field.label, Value: 'Unavailable', Clients: null, Coverage: issue,
        ...Object.fromEntries(demographicPrograms.map((program) => [program, null])) })
      continue
    }
    const counts = new Map<string, Map<string, number>>()
    for (const row of records) for (const label of values(row[field.key])) {
      const columnCounts = counts.get(label) ?? new Map<string, number>()
      if (row.ReportContribution === 1) columnCounts.set('Clients', (columnCounts.get('Clients') ?? 0) + 1)
      const program = text(row, 'Program')
      if (!isSv) columnCounts.set(program, (columnCounts.get(program) ?? 0) + 1)
      counts.set(label, columnCounts)
    }
    for (const [label, columnCounts] of [...counts].sort(([left], [right]) => left.localeCompare(right))) {
      demographicRows.push({ Demographic: field.label, Value: label, Clients: columnCounts.get('Clients') ?? 0, Coverage: '',
        ...Object.fromEntries(demographicPrograms.map((program) => [program, columnCounts.get(program) ?? 0])) })
    }
  }
  section(output, 'clients', 'demographics', 'Client demographics and enrollment characteristics',
    [column('Demographic', 'Characteristic'), column('Value', 'Recorded value'), ...demographicPrograms.map((program) => column(program, program, true)), clientColumn, column('Coverage', 'Coverage')],
    demographicRows, unavailable, 'One person can appear under more than one recorded value for a multi-select field. The client download includes the source program and enrollment for each count.')
  download(output, 'clients', 'Counted clients and demographics',
    'Sum ReportContribution for the unduplicated report count and ProgramContribution within a program. AgeGroup identifies the REACH reconciliation rows. Multiselect values use a pipe separator.', records, unavailable)
}

const serviceAliases = new Map<string, [string, string]>([
  ['case management|safety planning', ['Safety & Crisis Response', 'Physical Safety Planning']],
  ['victim advocacy|safety planning', ['Safety & Crisis Response', 'Emotional Safety Planning']],
  ['victim advocacy|emotional safety planning', ['Safety & Crisis Response', 'Emotional Safety Planning']],
  ['case management|criminal justice advocacy/accompaniment', ['Legal & Medical Advocacy', 'Criminal Justice Advocacy/Accompaniment']],
  ['victim advocacy|criminal justice advocacy/accompaniment', ['Legal & Medical Advocacy', 'Criminal Justice Advocacy/Accompaniment']],
  ['case management|civil justice advocacy/accompaniment', ['Legal & Medical Advocacy', 'Civil Legal Advocacy/Accompaniment']],
  ['victim advocacy|civil justice advocacy/accompaniment', ['Legal & Medical Advocacy', 'Civil Legal Advocacy/Accompaniment']],
  ['case management|general support', ['Emotional Wellness & Healing', 'General Support (all general, non-goal interactions)']],
  ['victim advocacy|general advocacy', ['Emotional Wellness & Healing', 'General Support (all general, non-goal interactions)']],
  ['counseling|individual counseling', ['Emotional Wellness & Healing', 'Individual Counseling']],
  ['case management|parent education', ['Family Support', 'Parenting Support']],
  ['case management|childcare', ['Family Support', 'Childcare']],
  ['victim advocacy|schedule transportation', ['Basic Needs', 'Transportation Assistance']],
  ['transportation|transportation', ['Basic Needs', 'Transportation Assistance']],
  ['crisis intervention|crisis intervention', ['Safety & Crisis Response', 'Crisis Intervention']],
  ['hotel voucher|hotel voucher', ['Housing & Stability', 'Hotel Voucher']],
])
const categoryAliases = new Map([
  ['general resource navigation', 'Resource Navigation'], ['legal advocacy', 'Legal & Medical Advocacy'],
])
const correctedServiceLabels = new Map([
  ['physcial safety planning', 'Physical Safety Planning'],
  ['tech safety panning', 'Tech Safety Planning'],
  ['indivdual counseling', 'Individual Counseling'],
  ['civil legal adovcacy/accompaniment', 'Civil Legal Advocacy/Accompaniment'],
])
const correctedServiceLabel = (label: string) => correctedServiceLabels.get(lower(label)) ?? label
const categories = new Map(SERVICE_CATEGORY_OPTIONS.map((label) => [lower(label), label]))

function serviceLabels(rawCategory: string, rawService: string): { category: string; service: string; unmapped: boolean } {
  const mapped = serviceAliases.get(`${lower(rawCategory)}|${lower(rawService)}`)
  if (mapped) return { category: mapped[0], service: mapped[1], unmapped: false }
  const category = categories.get(lower(rawCategory)) ?? categoryAliases.get(lower(rawCategory))
  if (!category) return {
    category: rawCategory ? 'Historical or unmapped category' : 'Category not recorded',
    service: rawCategory ? `${rawCategory} / ${rawService || 'not recorded'}` : rawService || 'Subservice not recorded',
    unmapped: true,
  }
  if (!rawService) return { category, service: 'Subservice not recorded', unmapped: true }
  const current = (SERVICE_OPTIONS_BY_CATEGORY[category] ?? ['Other'])
    .map(correctedServiceLabel).find((option) => lower(option) === lower(correctedServiceLabel(rawService)))
  return { category, service: current ?? rawService, unmapped: !current }
}

function addServices(output: QuarterlyCalculation, input: QuarterlyInput, context: Context, end: string, allowed: Set<string>, flag: Flags) {
  const unavailable = inputUnavailable(input, serviceTables)
  const minutesUnavailable = fieldUnavailable(input, 'Services', 'Minutes')
  const categoryUnavailable = fieldUnavailable(input, 'Services', 'ServiceCategory')
  const subserviceUnavailable = [categoryUnavailable, fieldUnavailable(input, 'Services', 'Service')].filter(Boolean).join(' ')
  const records: ReportRow[] = [], categoryRecipients = new Set<string>(), subserviceRecipients = new Set<string>(), people = new Set<string>()
  if (!unavailable) for (const row of input.snapshot.tables.Services) {
    const sourceId = rowId(row), enrollmentId = context.sourceEnrollments.get(sourceId) ?? ''
    const enrollment = context.enrollments.get(enrollmentId), program = programName(enrollment)
    if (enrollment && !allowed.has(program)) continue
    const rawDate = reportDay(text(row, 'DateofService'))
    if (rawDate === null) { flag('A Service had a missing or invalid date and could not be attributed to the selected quarter.'); continue }
    const date = reportDate(rawDate)
    if (!inPeriod(date, input.period.start, end)) continue
    const clientId = context.enrollmentClients.get(enrollmentId) ?? ''
    if (!sourceId || !enrollment || !clientId || !context.clients.has(clientId)) {
      flag('A period Service lacked a verified enrollment and client link and could not be attributed to a program.')
      continue
    }
    const rawCategory = text(row, 'ServiceCategory'), rawService = text(row, 'Service')
    const { category, service, unmapped } = serviceLabels(rawCategory, rawService)
    if (unmapped && !categoryUnavailable && !subserviceUnavailable) flag('A period Service had missing or unmapped category/subservice labels. Its recorded activity remains visible.')
    const minutes = minutesUnavailable ? null : nonnegative(row.Minutes)
    if (minutes === null && !minutesUnavailable) flag('A period Service had missing or invalid stored minutes. Affected hour totals are unavailable.')
    const categoryKey = JSON.stringify([clientId, category]), subserviceKey = JSON.stringify([clientId, category, service])
    const programCategoryKey = JSON.stringify([program, clientId, category]), programSubserviceKey = JSON.stringify([program, clientId, category, service])
    records.push(sourceRecord(input, row, 'Services', 'Services delivered', 1, {
      Program: program, ClientGUID: clientId, EnrollmentGUID: enrollmentId, QualifyingDate: date,
      InclusionReason: 'Actual dated Service linked to an in-scope program and Client Profile',
      CountKey: sourceId, RecordedCategory: rawCategory || null, RecordedService: rawService || null,
      ServiceCategory: categoryUnavailable ? null : category, Subservice: subserviceUnavailable ? null : service,
      CategoryRecipientKey: categoryUnavailable ? null : categoryKey, SubserviceRecipientKey: subserviceUnavailable ? null : subserviceKey,
      ReportClientContribution: Number(!people.has(clientId)),
      CategoryRecipientContribution: categoryUnavailable ? null : Number(!categoryRecipients.has(categoryKey)),
      ProgramCategoryRecipientContribution: categoryUnavailable ? null : Number(!categoryRecipients.has(programCategoryKey)),
      SubserviceRecipientContribution: subserviceUnavailable ? null : Number(!subserviceRecipients.has(subserviceKey)),
      ProgramSubserviceRecipientContribution: subserviceUnavailable ? null : Number(!subserviceRecipients.has(programSubserviceKey)),
      EnrollmentFunder: text(enrollment, 'Funder') || null, ServiceFunder: text(row, 'Funder') || null,
      MeetingMode: text(row, 'MeetingMode') || null, AdditionalDetail: text(row, 'AdditionalServiceDetail') || null,
      Minutes: minutes, Hours: minutes === null ? null : minutes / 60,
    }))
    people.add(clientId)
    categoryRecipients.add(categoryKey)
    categoryRecipients.add(programCategoryKey)
    subserviceRecipients.add(subserviceKey)
    subserviceRecipients.add(programSubserviceKey)
  }
  const minutes = totalIfComplete(records, 'Minutes')
  metric(output, 'Service records', unavailable ? null : records.length, unavailable || 'One contribution per dated Service record across all funders.', 'services')
  metric(output, 'Clients receiving services this quarter', unavailable ? null : people.size, unavailable ||
    'Distinct Client Profiles with actual Service activity in the quarter, including clients counted on the served ledger earlier in the fiscal year.', 'services')
  metric(output, 'Service hours', unavailable || minutesUnavailable || minutes === null ? null : minutes / 60,
    unavailable || minutesUnavailable || (minutes === null ? 'One or more counted Service records are missing valid stored minutes.' : 'Total stored Service minutes divided by 60.'), 'services')
  const serviceColumns = [programColumn, column('ServiceCategory', 'Service category'), clientColumn, column('Services', 'Service records', true), column('Hours', 'Hours', true)]
  function summarize(subservices: boolean, error: string): ReportRow[] {
    if (error) return []
    const byCategory = new Map<string, { row: ReportRow; records: number; clients: number; minutes: number | null }>()
    const overallLabel = input.family === 'des-sv' ? reach : allPrograms
    const at = (program: string, category: string, subservice: string) => {
      const key = JSON.stringify([program, category, subservice])
      const existing = byCategory.get(key)
      if (existing) return existing
      const group = { row: { Program: program, ServiceCategory: category, ...(subservices ? { Subservice: subservice } : {}) }, records: 0, clients: 0, minutes: 0 }
      byCategory.set(key, group)
      return group
    }
    if (!subservices) for (const category of SERVICE_CATEGORY_OPTIONS) at(overallLabel, category, '')
    for (const record of records) {
      const program = text(record, 'Program'), category = text(record, 'ServiceCategory'), service = subservices ? text(record, 'Subservice') : ''
      for (const scope of program === overallLabel ? [overallLabel] : [program, overallLabel]) {
        const group = at(scope, category, service)
        group.records++
        group.clients += Number(record[(scope === overallLabel ? '' : 'Program') + (subservices ? 'SubserviceRecipientContribution' : 'CategoryRecipientContribution')])
        group.minutes = group.minutes === null || record.Minutes === null ? null : group.minutes + Number(record.Minutes)
      }
    }
    return [...byCategory.values()].map(({ row, records, clients, minutes }) => ({
      ...row, Clients: clients, Services: records, Hours: minutesUnavailable || minutes === null ? null : minutes / 60,
    })).sort((left, right) => text(left, 'Program').localeCompare(text(right, 'Program')) ||
      text(left, 'ServiceCategory').localeCompare(text(right, 'ServiceCategory')) || text(left, 'Subservice').localeCompare(text(right, 'Subservice')))
  }
  const categoryError = unavailable || categoryUnavailable, subserviceError = unavailable || subserviceUnavailable
  section(output, 'services', 'service-categories', 'Service categories', serviceColumns, summarize(false, categoryError),
    categoryError, 'Client counts are distinct within each displayed group. Hours require valid stored minutes for each included Service.')
  section(output, 'services', 'subservices', 'Subservices', [
    ...serviceColumns.slice(0, 2), column('Subservice', 'Subservice'), ...serviceColumns.slice(2),
  ], summarize(true, subserviceError), subserviceError, 'Each Service contributes once at each applicable reporting level.')
  download(output, 'services', 'Contributing Services',
    'Sum Contribution for records, ReportClientContribution for unique recipients, the matching recipient-contribution fields for grouped counts, and valid Minutes for hours.', records, unavailable)
}

function addBeds(output: QuarterlyCalculation, input: QuarterlyInput, native: Awaited<ReturnType<typeof calculateNativeDesDvReport>> | null, context: Context, flag: Flags) {
  const unavailable = inputUnavailable(input, [...enrollmentTables, 'BedEnrollment', 'Links']) || native?.datasets.DES_DV_02_bednights?.unavailable || ''
  const stays = new Map((input.snapshot.tables.BedEnrollment ?? []).map((row) => [rowId(row), row]))
  const records: ReportRow[] = []
  if (!unavailable) for (const row of native?.datasets.DES_DV_02_bednights?.rows ?? []) {
    const sourceId = rowId(row, 'T2_RecordID'), source = stays.get(sourceId)
    const enrollmentId = context.sourceEnrollments.get(sourceId) ?? '', enrollment = context.enrollments.get(enrollmentId)
    const clientId = rowId(row, 'Client_ProfileID'), program = programName(enrollment)
    if (!source || !enrollment || !clientId) { flag('A counted bed stay lacked its original source, enrollment, or Client Profile.'); continue }
    if (!dvPrograms.some((name) => name === program)) continue
    const checkIn = text(row, 'CheckInDate'), checkOut = text(row, 'CheckOutDate'), nights = Number(row.Bednights)
    const first = checkIn < input.period.start ? input.period.start : checkIn
    records.push(sourceRecord(input, source, 'BedEnrollment', 'Completed bednights', nights, {
      Program: program, ClientGUID: clientId, EnrollmentGUID: enrollmentId, QualifyingDate: first,
      InclusionReason: 'Exhibit E completed-night interval intersecting the selected quarter',
      CheckIn: checkIn, CheckOut: checkOut || null, FirstCountedNight: first, LastCountedNight: reportDate(reportDay(first)! + nights - 1),
      EnrollmentFunder: text(enrollment, 'Funder') || null, CountKey: sourceId,
    }))
  }
  const totals = groupCount(records, 'Program')
  metric(output, 'Completed bednights', unavailable ? null : sum(records), unavailable ||
    'Completed nights by Bed Enrollment. Check-in is included. Checkout and today are excluded.', 'beds')
  section(output, 'activity', 'bednights', 'Completed bednights', [programColumn, column('Bednights', 'Completed nights', true)],
    unavailable ? [] : dvPrograms.filter((program) => program !== 'DV Outreach').map((program) => ({ Program: program, Bednights: totals.get(program) ?? 0 })),
    unavailable, 'Overlapping bed stays retain their original Exhibit E contributions and are flagged for review.')
  const capacity = input.snapshot.unavailable.Ref_ShelterCapacity || 'An authoritative capacity denominator for the selected period is unavailable.'
  metric(output, 'Shelter utilization', null, capacity)
  section(output, 'activity', 'capacity', 'Shelter utilization', [], [], capacity)
  download(output, 'beds', 'Contributing bed stays', 'Sum Contribution to reconcile completed bednights. Each row identifies one Bed Enrollment and its counted interval.', records, unavailable)
}

function periodSource(input: QuarterlyInput, table: string, programField: string, dateField: string, allowed: Set<string>, end: string, flag: Flags) {
  const qualified: Array<{ row: ReportRow; program: string; date: string }> = []
  for (const row of input.snapshot.tables[table] ?? []) {
    const program = programName({ Program: row[programField] })
    if (!allowed.has(program)) {
      if (!program || /^\d+$/.test(program)) flag(`${table} contained a source record with missing or unresolved program and no program was inferred.`)
      continue
    }
    const day = reportDay(text(row, dateField))
    if (day === null) { flag(`${table} contained an in-scope record with a missing or invalid date.`); continue }
    const date = reportDate(day)
    if (inPeriod(date, input.period.start, end)) qualified.push({ row, program, date })
  }
  return qualified
}

function addCalls(output: QuarterlyCalculation, input: QuarterlyInput, end: string, allowed: Set<string>, flag: Flags, isSv: boolean) {
  let rows: ReportRow[], unavailable: string
  if (isSv) {
    unavailable = inputUnavailable(input, [...serviceTables, 'Helpline'])
    rows = []
    if (!unavailable) {
      for (const row of input.snapshot.tables.Helpline) {
        if (programName(row) === reach && reportDay(text(row, 'DateOfContact')) === null) flag('A historical REACH Helpline record had a missing or invalid date.')
      }
      const data = calculateReachCalls(input)
      rows = data.rows
      unavailable = data.unavailable ?? ''
      output.warnings.push(...data.warnings)
    }
  } else {
    unavailable = inputUnavailable(input, ['Helpline'])
    rows = unavailable ? [] : periodSource(input, 'Helpline', 'Program', 'DateOfContact', allowed, end, flag)
      .map(({ row, program, date }) => sourceRecord(input, row, 'Helpline', 'Helpline calls', 1, {
        Program: program, QualifyingDate: date, ContactType: text(row, 'ContactType') || null,
        TimeOfContact: text(row, 'TimeOfContact') || null, CountKey: rowId(row), InclusionReason: 'Dated Helpline record from an in-scope DV program',
      }))
  }
  metric(output, 'Helpline calls', unavailable ? null : sum(rows), unavailable || (isSv
    ? 'Historical Helpline records plus distinct client, date, and time encounters from Phone Services.'
    : 'One contribution per qualifying Helpline record.'), 'calls')
  const totals = groupCount(rows, isSv ? 'SourceType' : 'Program')
  const breakdown = isSv ? [
    { Source: 'Historical Helpline records', Calls: totals.get('Helpline') ?? 0 },
    { Source: 'Phone Service encounters', Calls: totals.get('Services') ?? 0 },
    { Source: 'Total', Calls: sum(rows) },
  ] : [...allowed].map((program) => ({ Program: program, Calls: totals.get(program) ?? 0 }))
  section(output, 'activity', 'helpline-calls', 'Helpline calls', [isSv ? column('Source', 'Source') : programColumn, column('Calls', 'Calls', true)],
    unavailable ? [] : breakdown, unavailable)
  download(output, 'calls', isSv ? 'Call encounters and source records' : 'Contributing Helpline records',
    isSv ? 'Sum Contribution for calls. Historical Helpline records contribute one each. Phone Services in the same client/date/time encounter share one contribution.'
      : 'Sum Contribution for calls. Each row identifies one qualifying Helpline record.', rows, unavailable)
}

function addTurnaways(output: QuarterlyCalculation, input: QuarterlyInput, end: string, allowed: Set<string>, flag: Flags) {
  const sources = [
    { table: 'Helpline', program: 'Program', date: 'DateOfContact', outcome: 'CallerTurnaway', affirmative: ['yes', 'true'], negative: ['no', 'false'], reason: 'HelplineTurnawayReason' },
    { table: 'ShelterScreening', program: 'ProgramScreening', date: 'ScreenDate', outcome: 'PlacedInShelter', affirmative: ['no', 'false'], negative: ['yes', 'true'], reason: 'ShelterTurnawayReason' },
  ]
  const records: ReportRow[] = [], sourceErrors: string[] = [], aggregates: ReportRow[] = [], overlap = new Map<string, Set<string>>()
  const availableSources = new Map<string, ReportRow[]>()
  for (const definition of sources) {
    const { table, program, date, outcome, affirmative, negative, reason } = definition
    const error = inputUnavailable(input, [table]) || fieldUnavailable(input, table, outcome), reasonError = fieldUnavailable(input, table, reason)
    if (error) sourceErrors.push(error)
    const rows: ReportRow[] = [], reasons = new Map<string, { row: ReportRow; count: number }>()
    // The calls calculation already reports unresolved Helpline date/program fields.
    if (!error) for (const item of periodSource(input, table, program, date, allowed, end, table === 'Helpline' ? () => {} : flag)) {
      const result = lower(item.row[outcome])
      if (!affirmative.includes(result)) {
        if (!negative.includes(result)) flag(`${table} had a missing or unclear turnaway outcome. The record was not classified as a turnaway.`)
        continue
      }
      const label = reasonError ? 'Unavailable' : text(item.row, reason) || 'Reason not recorded'
      const counted = sourceRecord(input, item.row, table, 'Unmet shelter requests', 1, {
        Program: item.program, QualifyingDate: item.date, CountKey: rowId(item.row), Reason: label,
        Outcome: text(item.row, outcome), InclusionReason: table === 'Helpline' ? 'Helpline marked caller turned away' : 'Shelter Screening marked caller not placed',
      })
      rows.push(counted)
      for (const value of values(label)) {
        const key = JSON.stringify([item.program, value])
        const group = reasons.get(key) ?? { row: { Program: item.program, Source: table === 'Helpline' ? 'Helpline' : 'Shelter Screening', Reason: value, Coverage: reasonError }, count: 0 }
        group.count++
        reasons.set(key, group)
      }
      const clientId = text(counted, 'ClientGUID')
      if (clientId) {
        const key = JSON.stringify([item.program, clientId, item.date]), entries = overlap.get(key) ?? new Set<string>()
        entries.add(table)
        overlap.set(key, entries)
      }
    }
    records.push(...rows)
    aggregates.push(...[...reasons.values()].map(({ row, count }) => ({ ...row, Requests: count })))
    if (error) aggregates.push({ Source: table === 'Helpline' ? 'Helpline' : 'Shelter Screening', Program: 'All in-scope programs', Reason: 'Unavailable', Requests: null, Coverage: error })
    else availableSources.set(table, rows)
  }
  for (const sources of overlap.values()) if (sources.size > 1) flag('A Helpline turnaway and Shelter Screening turnaway shared a Client Profile, program, and date. Both source records remain counted for review.')
  const unavailable = sourceErrors.join(' ')
  metric(output, 'Unmet shelter requests', unavailable ? null : sum(records), unavailable ||
    'Record count across Helpline turnaways and Shelter Screenings marked not placed.', 'turnaways')
  section(output, 'activity', 'turnaways', 'Turnaways by source and reason',
    [programColumn, column('Source', 'Source'), column('Reason', 'Reason'), column('Requests', 'Records', true), column('Coverage', 'Coverage')], aggregates, '',
    'A source record contributes one request. Multiple recorded reasons can describe the same request and reason rows can therefore overlap.')
  download(output, 'turnaways', 'Contributing turnaway records',
    'Sum Contribution for unmet requests, then use source and reason to reconcile each breakdown. Same-day records from different sources retain their original IDs.', records, unavailable)
  if (unavailable) for (const [table, rows] of availableSources) {
    download(output, table === 'Helpline' ? 'helpline-turnaways' : 'screening-turnaways',
      table === 'Helpline' ? 'Contributing Helpline turnaways' : 'Contributing Shelter Screening turnaways',
      'Sum Contribution to reconcile the available source and use the Reason column for the breakdown.', rows)
  }
}

function addEvents(output: QuarterlyCalculation, input: QuarterlyInput, end: string, allowed: Set<string>, flag: Flags, isSv: boolean) {
  const unavailable = inputUnavailable(input, ['Event']), attendanceUnavailable = fieldUnavailable(input, 'Event', 'TotalAttendance')
  const materialsUnavailable = fieldUnavailable(input, 'Event', 'NumberOfMaterialsDistributed')
  const records = unavailable ? [] : periodSource(input, 'Event', 'Program', 'EventDate', allowed, end, flag).map(({ row, program, date }) => {
    const attendance = attendanceUnavailable ? null : nonnegative(row.TotalAttendance)
    if (attendance === null && !attendanceUnavailable) flag('An in-scope Event was missing valid total attendance. Affected attendance totals are unavailable.')
    return sourceRecord(input, row, 'Event', 'Events and attendance', 1, {
      Program: program, QualifyingDate: date, CountKey: rowId(row), InclusionReason: 'Actual dated Event recorded for an in-scope program',
      EventCategory: text(row, 'EventCategory') || null, EventType: text(row, 'EventType') || null, EventFunder: text(row, 'Funder') || null,
      AttendanceContribution: attendance,
      ...(isSv ? { MaterialsContribution: materialsUnavailable ? null : nonnegative(row.NumberOfMaterialsDistributed) } : {}),
    })
  })
  metric(output, 'Events', unavailable ? null : records.length, unavailable || 'One contribution per Event record.', 'events')
  const attendance = totalIfComplete(records, 'AttendanceContribution')
  metric(output, 'Event attendance', unavailable || attendanceUnavailable ? null : attendance,
    unavailable || attendanceUnavailable || (attendance === null ? 'One or more Event records are missing valid total attendance.' : 'Sum of recorded Total Attendance.'), 'events')
  const materials = totalIfComplete(records, 'MaterialsContribution')
  if (isSv) metric(output, 'Outreach materials distributed', unavailable || materialsUnavailable ? null : materials,
    unavailable || materialsUnavailable || (materials === null ? 'One or more Event records are missing the recorded material count.' : 'Sum of recorded materials distributed.'), 'events')
  const eventColumns = [programColumn, column('Events', 'Events', true), column('Attendance', 'Attendance', true), ...(isSv ? [column('Materials', 'Materials distributed', true)] : [])]
  section(output, 'activity', 'events', 'Events and attendance', eventColumns, unavailable ? [] : [...allowed].map((program) => {
    const inProgram = records.filter((row) => row.Program === program)
    return { Program: program, Events: inProgram.length, Attendance: attendanceUnavailable ? null : totalIfComplete(inProgram, 'AttendanceContribution'),
      ...(isSv ? { Materials: materialsUnavailable ? null : totalIfComplete(inProgram, 'MaterialsContribution') } : {}) }
  }), unavailable, attendanceUnavailable || 'Attendance sums the recorded event total once per event.')
  download(output, 'events', 'Contributing Events', 'Sum Contribution for Events, AttendanceContribution for attendance, and MaterialsContribution where available.', records, unavailable)
}

export async function calculateQuarterlyDes(input: QuarterlyInput, signal = new AbortController().signal, progress: (message: string) => void = () => {}): Promise<QuarterlyCalculation> {
  signal.throwIfAborted()
  const output: QuarterlyCalculation = { sections: [], metrics: [], downloads: [], warnings: [], rules: [] }
  const isSv = input.family === 'des-sv', programs = new Set<string>(isSv ? [reach] : dvPrograms)
  const context = buildQuarterlyContext(input), issues = new Map<string, number>()
  const flag: Flags = (issue) => issues.set(issue, (issues.get(issue) ?? 0) + 1)
  const { start, end: periodEnd } = input.period
  const asOf = reportDay(input.asOf), endDay = reportDay(periodEnd)
  if (asOf === null || endDay === null || reportDay(start) === null || reportDay(input.period.yearStart) === null) throw new Error('The DES report dates could not be validated.')
  const end = reportDate(Math.min(asOf, endDay))
  const clientError = inputUnavailable(input, serviceTables)
  const bedError = inputUnavailable(input, [...enrollmentTables, 'BedEnrollment', 'Links'])
  const transfers = new Set<string>()
  let native: Awaited<ReturnType<typeof calculateNativeDesDvReport>> | null = null
  if (!isSv && (!clientError || !bedError)) {
    // Reuse Exhibit E's original ledger and bed-night calculation. Recover ProjectType-aware
    // program labels from the source enrollments when rendering this report.
    const normalized = (input.snapshot.tables.ProgramEnrollment ?? []).map((row) => ({ ...row, Program: programName(row) || row.Program }))
    const documents = [...context.enrollmentClients].map(([RecordId, ParentId]) => ({ RecordId, ParentId }))
    const Links = [...context.sourceEnrollments].map(([LinkFromId, LinkToId]) => ({ LinkFromId, LinkToId }))
    native = await calculateNativeDesDvReport({ ...input.snapshot, tables: { ...input.snapshot.tables, ProgramEnrollment: normalized, documents, Links } },
      exhibitE, start, periodEnd, signal, progress, undefined, input.asOf)
    for (const row of native.datasets.Native_DES_DV_Audit?.rows ?? []) {
      if (row.Decision === 'Counted once after DV Outreach transfer.') transfers.add(rowId(row, 'T2_RecordID'))
      if (row.Issue !== 'Yes') continue
      if ((!bedError && row.Section === 'Bed Nights') || (!clientError && ['Linkage', 'People Served'].includes(text(row, 'Section')))) flag(text(row, 'Decision'))
    }
  }
  const servedUnavailable = clientError || native?.datasets.DES_DV_01_clients?.unavailable || ''
  const candidates = servedUnavailable ? [] : isSv ? await reachCandidates(input, context, end, flag, signal)
    : dvCandidates(native?.datasets.DES_DV_01_clients?.rows ?? [], context, new Map((input.snapshot.tables.Services ?? []).map((row) => [rowId(row), row])), transfers, flag)
  const fields = isSv ? [...demographics, referral] : demographics
  progress('Calculating DES served clients and demographics…')
  addClients(output, input, clientRecords(input, candidates, fields, flag), fields, servedUnavailable, isSv)
  signal.throwIfAborted()
  progress('Calculating DES services and activity…')
  addServices(output, input, context, end, programs, flag)
  addCalls(output, input, end, programs, flag, isSv)
  addEvents(output, input, end, programs, flag, isSv)
  if (!isSv) {
    addBeds(output, input, native, context, flag)
    addTurnaways(output, input, end, programs, flag)
  }
  output.rules.push(
    'Includes all funders. The DES fiscal year starts on October 1 and is identified by its ending year.',
    isSv ? 'REACH counts a continuing enrollment at October 1 when a qualifying earlier Service establishes served history. Otherwise the first qualifying dated Service of the fiscal year establishes the count date. Eligibility requires an Enrolled or Re-Enrolled REACH enrollment with valid dates.'
      : 'The Exhibit E ledger uses continuing-at-reset shelter enrollments, first DV Outreach service, and one eligible outreach-to-shelter transfer. Report totals count the client once and use the shelter candidate when both ledger counts fall in the quarter.',
    'Service activity and event totals use their actual source dates in the selected quarter.',
  )
  for (const [issue, count] of issues) output.warnings.push(`${count.toLocaleString()} record(s): ${issue}`)
  signal.throwIfAborted()
  return output
}
