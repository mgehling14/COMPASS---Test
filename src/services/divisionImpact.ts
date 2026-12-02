import { impactPeriodRange, type ImpactPeriod } from './impactMath'
import { readSharedCachedImpact } from './impactLoadCache'
import { PROGRAM_ENROLLMENT_FIELDS } from './programEnrollment'
import { loadProgramImpact, type ProgramImpactScope } from './programImpact'
import { loadDivisionClientHistory } from './impactHistory'
import type { DivisionImpactData } from './divisionImpactModel'
const PROGRAMS = PROGRAM_ENROLLMENT_FIELDS.find((field) => field.field === 'cmps_program')?.options || []
const cache = new Map<string, { value: DivisionImpactData; expiresAt: number }>()
export async function loadDivisionImpact(scope: ProgramImpactScope, period: ImpactPeriod, signal: AbortSignal): Promise<DivisionImpactData> {
  if (!scope.canViewTeam) throw new Error('Division Impact requires division reporting access.')
  const programs = PROGRAMS.filter((program) => scope.authorizedPrograms.some((allowed) => allowed.trim().toLowerCase() === program.toLowerCase()))
  const { from, toExclusive } = impactPeriodRange(period)
  if (!programs.length) return { programs, from, toExclusive, services: [], calls: [], clients: [], history: { enrollments: [], services: [] } }
  const key = JSON.stringify([programs, from, toExclusive])
  return readSharedCachedImpact(cache, key, signal, async (requestSignal) => {
    const reports = await Promise.all(programs.map((program) => loadProgramImpact({ ...scope, allowedStaff: undefined }, program, period, requestSignal)))
    const clients = [...new Map(reports.flatMap((report) => report.clients).map((row) => [row.id, row])).values()].map((client) => {
      const records = reports.flatMap((report) => report.clients.filter((row) => row.id === client.id))
      return { ...client, classifications: [...new Set(records.flatMap((row) => row.classifications))], enrollments: [...new Map(records.flatMap((row) => row.enrollments || []).map((row) => [row.enrollmentId, row])).values()] }
    })
    const history = await loadDivisionClientHistory(clients.map((row) => row.id), toExclusive, requestSignal)
    return { programs, from, toExclusive, services: reports.flatMap((report) => report.services), calls: reports.flatMap((report) => report.calls), clients, history }
  })
}
