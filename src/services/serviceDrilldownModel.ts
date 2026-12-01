import type { ImpactServiceRecord } from './impactMath'

export type ServiceDrilldownRow = ImpactServiceRecord & {
  staff: string; programStartDate: string; programEndDate: string; serviceDetail: string; funder: string; notes: string
}
export type ServiceDrilldownScope = { staffName: string; canViewTeam: boolean; programs: string[] }
const normalize = (value: string) => value.trim().toLocaleLowerCase()

export function scopeServiceDrilldown(rows: ServiceDrilldownRow[], scope: ServiceDrilldownScope, selectedProgram = 'all') {
  const allowed = new Set(scope.programs.map(normalize))
  return [...new Map(rows.filter((row) => allowed.has(normalize(row.program))
    && (selectedProgram === 'all' || normalize(row.program) === normalize(selectedProgram))
    && (scope.canViewTeam || !!normalize(scope.staffName) && normalize(row.staff) === normalize(scope.staffName)))
    .map((row) => [row.recordId || row.id, row])).values()]
}

export function groupServiceDrilldown(rows: ServiceDrilldownRow[]) {
  const staff = new Map<string, { label: string; rows: ServiceDrilldownRow[] }>()
  for (const row of rows) {
    const label = row.staff.trim() || 'Staff not recorded', key = normalize(label)
    if (!staff.has(key)) staff.set(key, { label, rows: [] })
    staff.get(key)!.rows.push(row)
  }
  const hours = (items: ServiceDrilldownRow[]) => items.reduce((sum, row) => sum + Math.max(0, Number(row.minutes) || 0), 0) / 60
  return [...staff].map(([key, group]) => {
    const categories = new Map<string, ServiceDrilldownRow[]>()
    for (const row of group.rows) {
      const category = row.category || 'Uncategorized'
      if (!categories.has(category)) categories.set(category, [])
      categories.get(category)!.push(row)
    }
    return { key, staff: group.label, count: group.rows.length, hours: hours(group.rows), categories: [...categories].map(([category, items]) => ({ category, count: items.length, hours: hours(items), rows: [...items].sort((a, b) => b.date.localeCompare(a.date) || a.clientName.localeCompare(b.clientName)) })).sort((a, b) => a.category.localeCompare(b.category)) }
  }).sort((a, b) => a.staff.localeCompare(b.staff))
}
