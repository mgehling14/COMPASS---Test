import type { ImpactHelplineRecord } from './impactMath'
import type { ServiceDrilldownRow } from './serviceDrilldownModel'
import type { ProgramImpactClient } from './programImpactModel'
import type { ImpactHistoryEnrollment, ImpactHistoryService } from './impactHistory'

export type DivisionImpactData = { programs: string[]; from: string; toExclusive: string; services: ServiceDrilldownRow[]; calls: ImpactHelplineRecord[]; clients?: ProgramImpactClient[]; history?: { enrollments: ImpactHistoryEnrollment[]; services: ImpactHistoryService[] } }
export function summarizeDivisionImpact(data: DivisionImpactData) {
  return data.programs.map((program) => {
    const services = [...new Map(data.services.filter((row) => row.program.toLowerCase() === program.toLowerCase()).map((row) => [row.recordId || row.id, row])).values()]
    const byClient = new Map<string, ServiceDrilldownRow[]>()
    for (const row of services) {
      const clientId = row.clientId.trim().replace(/[{}]/g, '').toLowerCase()
      if (!clientId) continue
      if (!byClient.has(clientId)) byClient.set(clientId, [])
      byClient.get(clientId)!.push(row)
    }
    const clients = [...byClient].map(([id, rows]): ProgramImpactClient => ({ id, recordId: rows[0].clientRecordId, name: rows[0].clientName || 'Client details unavailable', dob: '', races: [], ethnicity: '', gender: '', classifications: [], enrollments: [...new Map(rows.filter((row) => row.enrollmentId).map((row) => [row.enrollmentId, { enrollmentId: row.enrollmentId, enrollmentRecordId: row.enrollmentRecordId }])).values()] }))
    const calls = [...new Map(data.calls.filter((row) => row.program.toLowerCase() === program.toLowerCase()).map((row) => [row.id, row])).values()]
    return { program, clients, services, calls, clientsServed: clients.length, serviceHours: services.reduce((sum, row) => sum + Math.max(0, Number(row.minutes) || 0), 0) / 60, callCount: calls.length }
  })
}
