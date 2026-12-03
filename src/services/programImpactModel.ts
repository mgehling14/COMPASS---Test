import type { ImpactHelplineRecord } from './impactMath'
import type { ServiceDrilldownRow } from './serviceDrilldownModel'

export type ProgramImpactClient = { id: string; recordId: string; name: string; dob: string; races: string[]; ethnicity: string; gender: string; classifications: string[]; enrollments?: Array<{ enrollmentId: string; enrollmentRecordId: string }> }
export type ProgramImpactBed = { id: string; recordId: string; enrollmentId: string; enrollmentRecordId: string; clientId: string; clientRecordId: string; clientName: string; program: string; checkIn: string; checkOut: string }
export type ProgramImpactData = { program: string; from: string; toExclusive: string; today: string; clients: ProgramImpactClient[]; services: ServiceDrilldownRow[]; calls: ImpactHelplineRecord[]; beds: ProgramImpactBed[] }
export type ProgramImpactSession = { key: string; date: string; category: string; service: string; detail: string; minutes: number; rows: ServiceDrilldownRow[]; durationVaries: boolean }
export const normalizeImpact = (value: string) => value.trim().toLocaleLowerCase()
export function programImpactChoiceLabels(raw: unknown, formatted: unknown, options: string[]) {
  const display = String(formatted ?? '').trim(), value = String(raw ?? '').trim()
  const source = display && !/^[\d,;\s]+$/.test(display) ? display : value
  return [...new Set(source.split(/[;,]/).map((part) => part.trim()).filter(Boolean).map((part) => /^\d+$/.test(part) ? options[Number(part) - 125570000] || `Unmapped choice (${part})` : part))]
}
export const programHasBeds = (program: string) => !['dv outreach', 'reach center', 'reach sv'].includes(normalizeImpact(program))
export const programHasGroups = (program: string) => ['reach center', 'reach sv'].includes(normalizeImpact(program))
const DAY = 86_400_000
const time = (value: string) => {
  const timestamp = /^\d{4}-\d{2}-\d{2}$/.test(value) ? Date.parse(`${value}T00:00:00Z`) : NaN
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === value ? timestamp : NaN
}
const unique = <T extends { id: string }>(rows: T[]) => [...new Map(rows.filter((row) => row.id).map((row) => [row.id, row])).values()]

export function programImpactAge(dob: string, asOf: string) {
  if (!Number.isFinite(time(dob)) || !Number.isFinite(time(asOf)) || dob > asOf || new Date(time(dob)).toISOString().slice(0, 10) !== dob) return 'Unknown/Not Reported'
  const [year, month, day] = dob.split('-').map(Number), [currentYear, currentMonth, currentDay] = asOf.split('-').map(Number)
  const age = currentYear - year - Number(currentMonth < month || currentMonth === month && currentDay < day)
  return age < 18 ? 'Youth (17 and under)' : age < 50 ? 'Adult (18–49)' : 'Elder Adults (50+)'
}
export function clientBreakdown(clients: ProgramImpactClient[], read: (row: ProgramImpactClient) => string[]) {
  const map = new Map<string, ProgramImpactClient[]>()
  for (const row of unique(clients)) for (const label of new Set(read(row).map((value) => value.trim()).filter(Boolean))) {
    if (!map.has(label)) map.set(label, [])
    map.get(label)!.push(row)
  }
  return [...map].map(([label, rows]) => ({ label, value: rows.length, rows })).sort((a, b) => b.value - a.value || a.label.localeCompare(b.label))
}
export function serviceBreakdown(rows: ServiceDrilldownRow[], read: (row: ServiceDrilldownRow) => string) {
  const map = new Map<string, ServiceDrilldownRow[]>()
  for (const row of unique(rows)) {
    const label = read(row).trim() || 'Not recorded'
    if (!map.has(label)) map.set(label, [])
    map.get(label)!.push(row)
  }
  return [...map].map(([label, rows]) => ({ label, value: rows.length, clients: new Set(rows.map((row) => row.clientId).filter(Boolean)).size, hours: rows.reduce((sum, row) => sum + Math.max(0, row.minutes), 0) / 60, rows })).sort((a, b) => b.value - a.value || a.label.localeCompare(b.label))
}
export function programImpactSessions(rows: ServiceDrilldownRow[]): ProgramImpactSession[] {
  const sessions = new Map<string, ServiceDrilldownRow[]>()
  for (const row of unique(rows)) {
    if (!programHasGroups(row.program) || normalizeImpact(row.service) !== 'support groups') continue
    const key = JSON.stringify([row.program, row.date, row.category, row.service, row.serviceDetail].map(normalizeImpact))
    if (!sessions.has(key)) sessions.set(key, [])
    sessions.get(key)!.push(row)
  }
  return [...sessions].map(([key, items]) => ({ key, date: items[0].date, category: items[0].category, service: items[0].service, detail: items[0].serviceDetail || 'Group detail not recorded', minutes: Math.max(...items.map((row) => Math.max(0, row.minutes))), durationVaries: new Set(items.map((row) => row.minutes)).size > 1, rows: items })).sort((a, b) => b.date.localeCompare(a.date) || a.detail.localeCompare(b.detail))
}
export function programBedMetrics(beds: ProgramImpactBed[], from: string, toExclusive: string, today: string) {
  const start = time(from), end = Math.min(time(toExclusive), time(today))
  const intervals = new Map<string, Array<[number, number]>>()
  const completed: Array<ProgramImpactBed & { nights: number }> = [], occupied: ProgramImpactBed[] = [], invalid: ProgramImpactBed[] = []
  for (const row of unique(beds)) {
    const checkIn = time(row.checkIn), checkOut = row.checkOut ? time(row.checkOut) : Infinity
    if (!Number.isFinite(checkIn) || Number.isNaN(checkOut) || checkOut < checkIn) { invalid.push(row); continue }
    if (row.checkOut && row.checkOut >= from && row.checkOut < toExclusive && row.checkOut <= today) completed.push({ ...row, nights: (checkOut - checkIn) / DAY })
    const left = Math.max(checkIn, start), right = Math.min(checkOut, end)
    if (right <= left) continue
    occupied.push(row)
    const key = `${normalizeImpact(row.program)}|${row.clientId || row.id}`
    if (!intervals.has(key)) intervals.set(key, [])
    intervals.get(key)!.push([left, right])
  }
  let bedNights = 0
  for (const items of intervals.values()) {
    items.sort((a, b) => a[0] - b[0])
    let left = items[0][0], right = items[0][1]
    for (const [nextLeft, nextRight] of items.slice(1)) {
      if (nextLeft <= right) right = Math.max(right, nextRight)
      else { bedNights += (right - left) / DAY; left = nextLeft; right = nextRight }
    }
    bedNights += (right - left) / DAY
  }
  return { bedNights, averageStay: completed.length ? completed.reduce((sum, row) => sum + row.nights, 0) / completed.length : null, completed, occupied, invalid }
}
export function summarizeProgramImpact(data: ProgramImpactData) {
  const services = unique(data.services), servedIds = new Set(services.map((row) => row.clientId).filter(Boolean))
  const clients = unique(data.clients).filter((row) => servedIds.has(row.id))
  const periodEnd = new Date(time(data.toExclusive) - DAY).toISOString().slice(0, 10), asOf = periodEnd < data.today ? periodEnd : data.today
  const known = (values: string[]) => values.length ? values : ['Unknown/Not Reported']
  const sessions = programImpactSessions(services)
  return { services, clients, asOf, calls: unique(data.calls), totalHours: services.reduce((sum, row) => sum + Math.max(0, row.minutes), 0) / 60,
    demographics: [
      { title: 'Clients Served by Race', items: clientBreakdown(clients, (row) => known(row.races)) },
      { title: 'Clients Served by Ethnicity', items: clientBreakdown(clients, (row) => [row.ethnicity || 'Unknown/Not Reported']) },
      { title: 'Clients Served by Age', items: clientBreakdown(clients, (row) => [programImpactAge(row.dob, asOf)]) },
      { title: 'Clients Served by Gender', items: clientBreakdown(clients, (row) => [row.gender || 'Unknown/Not Reported']) },
      { title: 'Clients Served by Special Classification', items: clientBreakdown(clients, (row) => known(row.classifications)) },
    ], categories: serviceBreakdown(services, (row) => row.category), serviceTypes: serviceBreakdown(services, (row) => row.service),
    referrals: serviceBreakdown(services.filter((row) => /referral/i.test(row.service)), (row) => row.referralDestination || 'Destination not recorded'),
    sessions, groupHours: sessions.reduce((sum, row) => sum + row.minutes, 0) / 60,
    bed: programBedMetrics(data.beds, data.from, data.toExclusive, data.today) }
}
