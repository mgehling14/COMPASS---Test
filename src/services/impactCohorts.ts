import type { DivisionImpactData } from './divisionImpactModel'
import { summarizeDivisionImpact } from './divisionImpactModel'
export function divisionCohorts(data: DivisionImpactData) {
  const periodEnd = new Date(Date.parse(`${data.toExclusive}T00:00:00Z`) - 86400000).toISOString().slice(0, 10)
  const year = Number(periodEnd.slice(0, 4)) - Number(periodEnd.slice(5, 7) < '10'), fiscalStart = `${year}-10-01`
  return summarizeDivisionImpact(data).map((program) => {
    const groups = ['Continuing', 'New This Period', 'New To Division'].map((label) => ({ label, clients: [] as typeof program.clients }))
    for (const client of program.clients) {
      const history = data.history?.services.filter((row) => row.clientId === client.id) || []
      const crossing = data.history?.enrollments.some((row) => row.clientId === client.id && row.start && row.start < fiscalStart && (!row.end || row.end >= fiscalStart))
      const alreadyServedThisYear = history.some((row) => row.date >= fiscalStart && row.date < data.from)
      const priorHistory = history.some((row) => row.date < data.from)
      groups[crossing || alreadyServedThisYear ? 0 : priorHistory ? 1 : 2].clients.push(client)
    }
    return { program: program.program, groups }
  })
}
