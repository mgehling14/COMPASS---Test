import { isAnnualDemographics } from './annualDemographics'

import type { LegacyReport, ReportCatalog, ReportView } from './reportTypes'
import { EXHIBIT_E_CLIENT_DQ_ID, EXHIBIT_E_HOUR_REQUIREMENTS, EXHIBIT_E_EXITS_DQ_ID, EXHIBIT_E_EXIT_REQUIREMENTS, isNativeDesDvReport, planNativeDesDvReport } from './nativeDesDvPlan'
import { usesDesExhibitEDqCalendar, usesOvwFiscalCalendar } from './ovwFiscalCalendar'
export type ReportPlan = { datasets: Record<string, { tables: string[]; unavailable: string }>; required: Record<string, string[]> }
export function planLegacyReport(report: LegacyReport, catalog: ReportCatalog): ReportPlan {
  if (report.id === EXHIBIT_E_EXITS_DQ_ID) return { required: EXHIBIT_E_EXIT_REQUIREMENTS, datasets: { DES_DV_monthly_02_data: { tables: Object.keys(EXHIBIT_E_EXIT_REQUIREMENTS), unavailable: '' } } }
  if (isNativeDesDvReport(report)) return planNativeDesDvReport(report)
  const views = new Map(catalog.views.map((view) => [view.name, view])), result: ReportPlan = { datasets: {}, required: {} }
  for (const dataset of report.datasets) {
    const tables = new Set<string>(), requirements = new Map<string, Set<string>>(), visited = new Set<string>()
    let problem = ''
    function addFields(required: Record<string, string[]>) { for (const [table, fields] of Object.entries(required)) { const selected = requirements.get(table) || new Set<string>(); for (const field of fields) selected.add(field); requirements.set(table, selected) } }
    function visit(dependency: string, trail: string[]) {
      if (dependency.startsWith('table:')) { tables.add(dependency.slice(6)); return }
      if (trail.includes(dependency)) throw new Error(`Report SQL view cycle: ${trail.join(' → ')} → ${dependency}`)
      if (visited.has(dependency)) return
      const view: ReportView | undefined = views.get(dependency)
      if (!view) { problem = `Missing legacy view ${dependency}.`; return }
      visited.add(dependency); addFields(view.requirements)
      for (const child of view.dependencies) visit(child, [...trail, dependency])
    }
    if (report.id === EXHIBIT_E_CLIENT_DQ_ID && dataset.name === 'DES_DV_monthly_02_MCBAHours') {
      result.datasets[dataset.name] = { tables: Object.keys(EXHIBIT_E_HOUR_REQUIREMENTS), unavailable: '' }
      for (const [table, fields] of Object.entries(EXHIBIT_E_HOUR_REQUIREMENTS)) result.required[table] = [...new Set([...(result.required[table] || []), ...fields])]
      continue
    }
    addFields(dataset.requirements)
    for (const dependency of dataset.dependencies) visit(dependency, [])
    const references = [...tables].filter((table) => catalog.deferredReferences.includes(table)
      && !(table === 'Ref_Dates' && isAnnualDemographics(report))
      && !(table === 'Ref_Dates' && (usesOvwFiscalCalendar(report) || usesDesExhibitEDqCalendar(report))))
    if (references.length) problem = `${references.join(', ')} reference data is deferred. This dataset is unavailable, not a zero count.`
    result.datasets[dataset.name] = { tables: [...tables], unavailable: problem }
    if (!problem) for (const [table, columns] of requirements) result.required[table] = [...new Set([...(result.required[table] || []), ...columns])]
  }
  return result
}
