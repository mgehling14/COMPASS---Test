export type ImpactRole = 'staff' | 'supervisor' | 'manager' | 'director' | 'admin'
export function impactSections(role: ImpactRole) {
  if (role === 'director') return ['division']
  if (role === 'manager') return ['program', 'roster', 'drilldown']
  if (role === 'supervisor') return ['my', 'roster', 'drilldown', 'program']
  if (role === 'admin') return ['my', 'roster', 'drilldown', 'program', 'division']
  return ['my', 'roster', 'drilldown']
}
export const matchesImpactStaff = (name: string, allowed?: string[]) => allowed === undefined || allowed.some((value) => value.trim().toLowerCase() === name.trim().toLowerCase())
