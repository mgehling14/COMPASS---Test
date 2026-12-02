import type { ImpactHelplineRecord, ImpactServiceRecord } from './impactMath'

const normalize = (value: string) => value.trim().toLowerCase()
export const isReachImpactProgram = (program: string) => ['reach center', 'reach sv', 'sv helpline', '125570005'].includes(normalize(program))
export const isPhoneImpactMethod = (value: string) => ['phone', '125570001'].includes(normalize(value))

/** One REACH call per linked client and service date, retaining every contributing PHONE service. */
export function reachServiceCalls(services: ImpactServiceRecord[]): ImpactHelplineRecord[] {
  const grouped = new Map<string, ImpactServiceRecord[]>()
  const unique = new Map(services.filter((row) => row.id).map((row) => [row.recordId || row.id, row]))
  for (const row of unique.values()) {
    const clientId = row.clientId.replace(/[{}]/g, '').trim().toLowerCase(), date = row.date.slice(0, 10)
    if (!isReachImpactProgram(row.program) || !isPhoneImpactMethod(row.contactMethod || '') || !clientId || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue
    const key = `${clientId}|${date}`
    if (!grouped.has(key)) grouped.set(key, [])
    grouped.get(key)!.push(row)
  }
  return [...grouped].map(([key, rows]) => ({ id: `reach-phone:${key}`, recordId: '', date: rows[0].date.slice(0, 10), contactType: 'PHONE service contact', program: 'REACH Center', clientId: rows[0].clientId, clientRecordId: rows[0].clientRecordId, clientName: rows[0].clientName, source: 'reach-service' as const, services: rows })).sort((a, b) => b.date.localeCompare(a.date) || a.clientId.localeCompare(b.clientId))
}
export function combineImpactCalls(services: ImpactServiceRecord[], helpline: ImpactHelplineRecord[]): ImpactHelplineRecord[] {
  const standard = [...new Map(helpline.filter((row) => row.source !== 'reach-service' && !isReachImpactProgram(row.program)).map((row) => [row.recordId || row.id, row])).values()]
  return [...standard, ...reachServiceCalls(services)]
}
