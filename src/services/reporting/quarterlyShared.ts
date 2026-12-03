import { reportDate, reportDay } from '../desDvReport'
import { rowValue } from './rdlExpressions'
import type { QuarterlyInput } from './quarterlyTypes'
import type { ReportRow } from './reportTypes'

const GUID = /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/
const normalized = (value: string) => value.trim().toLowerCase()

export const QUARTERLY_PROGRAMS = [
  'Autumn House', 'Autumn House Transitional', 'CAAFA Shelter', 'DV Outreach',
  'DVSTOP', 'Faith House', 'Faith House Transitional', 'REACH Center',
] as const

export function text(row: ReportRow | undefined, key: string): string {
  return String(rowValue(row, key) ?? '').trim()
}

export function rowId(row: ReportRow | undefined, key = 'RecordID'): string {
  const value = text(row, key).replace(/^\{(.*)\}$/, '$1').trim().toLowerCase()
  return GUID.test(value) ? value : ''
}

export function programName(enrollment: ReportRow | undefined): string {
  const value = text(enrollment, 'Program')
  const key = normalized(value)
  if (['caafa outreach', 'mcba', 'caafa outreach phone log call'].includes(key)) return 'DV Outreach'
  if (['reach', 'sv helpline', 'sv helpline call'].includes(key)) return 'REACH Center'
  if (key === 'autumn house transitional housing') return 'Autumn House Transitional'
  if (key === 'faith house transitional housing') return 'Faith House Transitional'
  if ((key === 'autumn house' || key === 'faith house') && normalized(text(enrollment, 'ProjectType')) === 'transitional housing') {
    return key === 'autumn house' ? 'Autumn House Transitional' : 'Faith House Transitional'
  }
  return QUARTERLY_PROGRAMS.find((program) => normalized(program) === key) ?? value
}

export function inPeriod(date: string, from: string, to: string): boolean {
  const day = reportDay(date), first = reportDay(from), last = reportDay(to)
  return day !== null && first !== null && last !== null && first <= day && day <= last
}

export function ageAt(client: ReportRow | undefined, enrollment: ReportRow | undefined, date: string): { age: number | null; group: 'Adult' | 'Child' | 'Unknown' } {
  const birth = reportDay(text(client, 'dob')), asOf = reportDay(date)
  if (birth !== null && asOf !== null && birth <= asOf) {
    const birthday = reportDate(birth), reference = reportDate(asOf)
    const age = Number(reference.slice(0, 4)) - Number(birthday.slice(0, 4)) - Number(reference.slice(5) < birthday.slice(5))
    return { age, group: age < 18 ? 'Child' : 'Adult' }
  }
  const type = normalized(text(enrollment, 'ClientType'))
  return { age: null, group: type === 'adult' ? 'Adult' : type === 'child' ? 'Child' : 'Unknown' }
}

type QuarterlyContext = {
  clients: Map<string, ReportRow>
  enrollments: Map<string, ReportRow>
  enrollmentClients: Map<string, string>
  sourceEnrollments: Map<string, string>
  sourceClients: Map<string, string>
}

function relationships(rows: ReportRow[], sourceKey: string, targetKey: string, targets: ReadonlyMap<string, ReportRow>, accept: (target: string) => boolean = () => true) {
  const output = new Map<string, string>(), conflicts = new Set<string>()
  for (const row of rows) {
    const source = rowId(row, sourceKey), target = rowId(row, targetKey)
    if (!source || !target || !targets.has(target) || !accept(target) || conflicts.has(source)) continue
    const existing = output.get(source)
    if (existing && existing !== target) {
      output.delete(source)
      conflicts.add(source)
    } else output.set(source, target)
  }
  return output
}

const contexts = new WeakMap<QuarterlyInput['snapshot'], QuarterlyContext>()

export function buildQuarterlyContext(input: QuarterlyInput): QuarterlyContext {
  const cached = contexts.get(input.snapshot)
  if (cached) return cached
  const { tables } = input.snapshot
  const clients = new Map<string, ReportRow>()
  const enrollments = new Map<string, ReportRow>()
  for (const row of tables.Client_Profile ?? []) {
    const id = rowId(row, 'document_id')
    if (id) clients.set(id, row)
  }
  for (const row of tables.ProgramEnrollment ?? []) {
    const id = rowId(row)
    if (id) enrollments.set(id, row)
  }
  const sourceClients = relationships(tables.documents ?? [], 'RecordId', 'ParentId', clients)
  const enrollmentClients = new Map([...enrollments.keys()].flatMap((id) => {
    const client = sourceClients.get(id)
    return client ? [[id, client] as const] : []
  }))
  const sourceEnrollments = relationships(tables.Links ?? [], 'LinkFromId', 'LinkToId', enrollments, (target) => enrollmentClients.has(target))
  for (const [id, enrollment] of sourceEnrollments) {
    const client = sourceClients.get(id)
    if (client && client !== enrollmentClients.get(enrollment)) {
      sourceEnrollments.delete(id)
      sourceClients.delete(id)
    }
  }
  const context = { clients, enrollments, enrollmentClients, sourceEnrollments, sourceClients }
  contexts.set(input.snapshot, context)
  return context
}

// Enrich only the visible page using relationships already checked for this run.
export function quarterlyRecordContext(input: QuarterlyInput, row: ReportRow): ReportRow {
  const { clients, enrollments } = buildQuarterlyContext(input)
  const client = clients.get(String(row.ClientGUID)), enrollment = enrollments.get(String(row.EnrollmentGUID))
  return {
    ClientName: [text(client, 'first_name'), text(client, 'last_name')].filter(Boolean).join(' '),
    DateOfBirth: text(client, 'dob'), ProgramStart: text(enrollment, 'ServiceStartDate'), ProgramEnd: text(enrollment, 'ServiceEndDate'),
  }
}

const DATE_FIELDS: Record<string, string> = {
  ProgramEnrollment: 'ServiceStartDate', Services: 'DateofService', BedEnrollment: 'CheckInDate',
  Helpline: 'DateOfContact', ShelterScreening: 'ScreenDate', Event: 'EventDate', VOCAForm: 'CreationDate',
}

export function sourceRecord(input: QuarterlyInput, row: ReportRow, table: string, metric: string, contribution: number, extra: ReportRow = {}): ReportRow {
  const { enrollments, enrollmentClients, sourceEnrollments, sourceClients } = buildQuarterlyContext(input)
  const source = rowId(row, table === 'Client_Profile' ? 'document_id' : 'RecordID')
  const enrollment = table === 'ProgramEnrollment' ? source : sourceEnrollments.get(source) ?? ''
  const client = table === 'Client_Profile' ? source : enrollmentClients.get(enrollment) ?? sourceClients.get(source) ?? ''
  const displayId = (id: string) => id ? input.snapshot.displayIds[id] || id : ''
  const parent = enrollments.get(enrollment)
  const program = programName(parent ?? (table === 'ShelterScreening' ? { Program: text(row, 'ProgramScreening') } : row))
  return {
    Report: input.family, Metric: metric, PeriodStart: input.period.start, PeriodEnd: input.period.end,
    Program: program, ClientGUID: client, EnrollmentGUID: enrollment, SourceID: source,
    ClientRecordID: displayId(client), EnrollmentRecordID: displayId(enrollment), SourceRecordID: displayId(source),
    SourceType: table, QualifyingDate: text(row, DATE_FIELDS[table] ?? ''),
    EnrollmentFunder: text(parent, 'Funder'), ServiceFunder: table === 'Services' ? text(row, 'Funder') : '',
    CountKey: source, Contribution: contribution, InclusionReason: contribution ? 'Contributed to metric' : 'Supporting source record',
    ...extra,
  }
}

// Normalize an explicit clock value while keeping meaningful seconds. An ISO
// offset is resolved to UTC, and a time without an offset retains its clock.
function encounterTime(value: string): string {
  const match = value.match(/^(?:(\d{4}-\d{2}-\d{2})T)?(\d{1,2}):(\d{2})(?::(\d{2})(\.\d{1,7})?)?\s*(AM|PM|Z|[+-]\d{2}:\d{2})?$/i)
  if (!match) return ''
  const [, date, hourText, minute, second = '00', fraction = '', suffix = ''] = match
  let hour = Number(hourText)
  if ((date && reportDay(date) === null) || Number(minute) > 59 || Number(second) > 59) return ''
  if (/^(AM|PM)$/i.test(suffix)) {
    if (hour < 1 || hour > 12 || date) return ''
    hour = hour % 12 + (/^PM$/i.test(suffix) ? 12 : 0)
  } else if (hour > 23) return ''
  const time = `${String(hour).padStart(2, '0')}:${minute}:${second}`
  if (!/^[+-]/.test(suffix)) return time + fraction.replace(/\.?0+$/, '')
  const utc = Date.parse(`${date ?? '2000-01-01'}T${time}${suffix}`)
  return Number.isFinite(utc) ? new Date(utc).toISOString().slice(11, 19) + fraction.replace(/\.?0+$/, '') : ''
}

export function calculateReachCalls(input: QuarterlyInput): { rows: ReportRow[]; warnings: string[]; unavailable?: string } {
  const { snapshot, period, asOf } = input
  const reasons = ['Helpline', 'Services', 'ProgramEnrollment', 'Client_Profile']
    .map((table) => {
      const error = snapshot.unavailable[table]
      if (error) return table + ': ' + error
      return Object.hasOwn(snapshot.tables, table) ? '' : table + ' was not read.'
    })
    .filter(Boolean)
  const modeUnavailable = snapshot.unavailableFields?.['Services.MeetingMode']
  if (modeUnavailable) reasons.push(modeUnavailable)
  if (reasons.length) return { rows: [], warnings: [], unavailable: reasons.join(' ') }

  const { enrollments, enrollmentClients, sourceEnrollments, sourceClients } = buildQuarterlyContext(input)
  const end = reportDay(asOf) !== null && asOf < period.end ? asOf : period.end
  const rows: ReportRow[] = [], warnings: string[] = []
  const helplineTimesByClientDay = new Map<string, Set<string>>(), encounters = new Map<string, ReportRow[]>()
  let unresolved = 0, overlaps = 0
  for (const row of snapshot.tables.Helpline ?? []) {
    const date = reportDay(text(row, 'DateOfContact'))
    if (programName(row) !== 'REACH Center' || date === null || reportDate(date) >= '2026-11-01' || !inPeriod(reportDate(date), period.start, end)) continue
    const client = sourceClients.get(rowId(row))
    const time = encounterTime(text(row, 'TimeOfContact'))
    rows.push(sourceRecord(input, row, 'Helpline', 'Calls', 1, {
      QualifyingDate: reportDate(date), SourceTime: text(row, 'TimeOfContact'),
      CountKey: `Helpline|${rowId(row)}`, InclusionReason: 'One historical Helpline record',
    }))
    if (client) {
      const key = `${client}|${reportDate(date)}`
      const times = helplineTimesByClientDay.get(key) ?? new Set<string>()
      times.add(time)
      helplineTimesByClientDay.set(key, times)
    }
  }
  for (const row of snapshot.tables.Services ?? []) {
    const id = rowId(row), enrollment = sourceEnrollments.get(id) ?? '', parent = enrollments.get(enrollment)
    const date = reportDay(text(row, 'DateofService'))
    if (programName(parent) !== 'REACH Center' || normalized(text(row, 'MeetingMode')) !== 'phone' || date === null || !inPeriod(reportDate(date), period.start, end)) continue
    const client = enrollmentClients.get(enrollment), time = encounterTime(text(row, 'Time'))
    if (!client || !time) { unresolved++; continue }
    const key = `${client}|${reportDate(date)}|${time}|Phone`
    const members = encounters.get(key) ?? []
    members.push(row)
    encounters.set(key, members)
  }
  for (const [key, members] of encounters) {
    const [client, date, time] = key.split('|')
    const helplineTimes = helplineTimesByClientDay.get(`${client}|${date}`)
    const possibleOverlap = helplineTimes?.has('') || helplineTimes?.has(time)
    if (possibleOverlap) overlaps++
    members.sort((a, b) => rowId(a).localeCompare(rowId(b)))
    const memberIds = members.map((row) => input.snapshot.displayIds[rowId(row)] || rowId(row)).join(' | ')
    for (const [index, row] of members.entries()) {
      rows.push(sourceRecord(input, row, 'Services', 'Calls', Number(index === 0), {
        QualifyingDate: date, SourceTime: text(row, 'Time'), EncounterTime: time, EncounterMemberIDs: memberIds,
        CountKey: `Services|${key}`, PossibleCrossSourceOverlap: possibleOverlap ? 'Yes' : '',
        InclusionReason: index === 0 ? 'One call for this client, service date, time and Phone encounter' : 'Additional Service in the same Phone encounter',
      }))
    }
  }
  if (overlaps) warnings.push(`${overlaps} REACH Phone encounter(s) have a possible same-client, same-day Helpline overlap. Both sources retain their own counts.`)
  const unavailable = unresolved ? `${unresolved} REACH Phone Service record(s) lack a valid time of service or verified client link. The full call total is unavailable.` : undefined
  if (unavailable) warnings.push(unavailable)
  return { rows, warnings, ...(unavailable ? { unavailable } : {}) }
}
