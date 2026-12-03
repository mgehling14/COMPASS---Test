import type { ImpactHelplineRecord, ImpactServiceRecord } from './impactMath'

const normalize = (value: string) => value.trim().toLowerCase()
export const isReachImpactProgram = (program: string) => ['reach center', 'reach sv', 'sv helpline', '125570005'].includes(normalize(program))
export const isPhoneImpactMethod = (value: string) => ['phone', '125570001'].includes(normalize(value))

export const REACH_HELPLINE_END = '2026-11-01'
export const REACH_TRANSITION_START = '2026-10-01'
export function normalizeImpactTime(value = '') {
  const match = value.trim().match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?$/i)
  if (!match) return ''
  let hour = Number(match[1]); const minute = Number(match[2]), suffix = match[3]?.toUpperCase()
  if (minute > 59 || hour > (suffix ? 12 : 23) || suffix && hour === 0) return ''
  if (suffix) hour = hour % 12 + (suffix === 'PM' ? 12 : 0)
  return `${String(hour).padStart(2, '0')}:${match[2]}`
}
/** Multiple services at the same client/date/time represent one PHONE contact. */
export function reachServiceCalls(services: ImpactServiceRecord[]): ImpactHelplineRecord[] {
  const grouped = new Map<string, ImpactServiceRecord[]>()
  const unique = new Map(services.filter((row) => row.id).map((row) => [row.recordId || row.id, row]))
  for (const row of unique.values()) {
    const clientId = row.clientId.replace(/[{}]/g, '').trim().toLowerCase(), date = row.date.slice(0, 10)
    if (!isReachImpactProgram(row.program) || !isPhoneImpactMethod(row.contactMethod || '') || !clientId || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue
    const key = `${clientId}|${date}|${normalizeImpactTime(row.serviceTime) || 'time-not-recorded'}`
    if (!grouped.has(key)) grouped.set(key, [])
    grouped.get(key)!.push(row)
  }
  return [...grouped].map(([key, rows]) => ({ id: `reach-phone:${key}`, recordId: '', date: rows[0].date.slice(0, 10), time: normalizeImpactTime(rows[0].serviceTime), missingTime: !normalizeImpactTime(rows[0].serviceTime), outcomes: [...new Set(rows.map((row) => row.service))], contactType: 'PHONE service contact', program: 'REACH Center', clientId: rows[0].clientId, clientRecordId: rows[0].clientRecordId, clientName: rows[0].clientName, source: 'reach-service' as const, services: rows })).sort((a, b) => b.date.localeCompare(a.date) || a.clientId.localeCompare(b.clientId))
}
export function combineImpactCalls(services: ImpactServiceRecord[], helpline: ImpactHelplineRecord[]): ImpactHelplineRecord[] {
  const standard = [...new Map(helpline.filter((row) => row.source !== 'reach-service' && (!isReachImpactProgram(row.program) || row.date >= REACH_TRANSITION_START && row.date < REACH_HELPLINE_END)).map((row) => [row.recordId || row.id, { ...row, program: isReachImpactProgram(row.program) ? 'REACH Center' : row.program }])).values()]
  return [...standard, ...reachServiceCalls(services)]
}
