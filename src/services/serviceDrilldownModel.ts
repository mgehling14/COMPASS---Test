import type { ImpactServiceRecord } from './impactMath'

export type ServiceDrilldownRow = ImpactServiceRecord & {
  staff: string; enrollmentRecordId: string; programStartDate: string; programEndDate: string; serviceDetail: string; funder: string; notes: string; referralDestination?: string
}
export type ServiceDrilldownScope = { staffName: string; canViewTeam: boolean; programs: string[]; allowedStaff?: string[] }
const normalize = (value: string) => value.trim().toLocaleLowerCase()

export function scopeServiceDrilldown(rows: ServiceDrilldownRow[], scope: ServiceDrilldownScope, selectedProgram = 'all') {
  const allowed = new Set(scope.programs.map(normalize))
  return [...new Map(rows.filter((row) => allowed.has(normalize(row.program))
    && (selectedProgram === 'all' || normalize(row.program) === normalize(selectedProgram))
    && (scope.allowedStaff === undefined || scope.allowedStaff.some((name) => normalize(name) === normalize(row.staff)))
    && (scope.canViewTeam || !!normalize(scope.staffName) && normalize(row.staff) === normalize(scope.staffName)))
    .map((row) => [row.recordId || row.id, row])).values()]
}

function serviceTotals(rows: ServiceDrilldownRow[]) {
  return { count: rows.length, hours: rows.reduce((sum, row) => sum + Math.max(0, Number(row.minutes) || 0), 0) / 60,
    clients: new Set(rows.map((row) => normalize(row.clientId || '').replace(/[{}]/g, '')).filter(Boolean)).size }
}

export function summarizeServiceDrilldown(rows: ServiceDrilldownRow[]) {
  const categories = new Map<string, ServiceDrilldownRow[]>()
  for (const row of rows) {
    const category = row.category || 'Uncategorized'
    if (!categories.has(category)) categories.set(category, [])
    categories.get(category)!.push(row)
  }
  return { ...serviceTotals(rows), categories: [...categories].map(([category, items]) => ({ category, ...serviceTotals(items), rows: [...items].sort((a, b) => b.date.localeCompare(a.date) || a.clientName.localeCompare(b.clientName)) })).sort((a, b) => a.category.localeCompare(b.category)) }
}

export function groupServiceDrilldown(rows: ServiceDrilldownRow[]) {
  const staff = new Map<string, { label: string; rows: ServiceDrilldownRow[] }>()
  for (const row of rows) {
    const label = row.staff.trim() || 'Staff not recorded', key = normalize(label)
    if (!staff.has(key)) staff.set(key, { label, rows: [] })
    staff.get(key)!.rows.push(row)
  }
  return [...staff].map(([key, group]) => {
    return { key, staff: group.label, ...summarizeServiceDrilldown(group.rows) }
  }).sort((a, b) => Number(a.key === 'staff not recorded') - Number(b.key === 'staff not recorded') || a.staff.localeCompare(b.staff))
}
