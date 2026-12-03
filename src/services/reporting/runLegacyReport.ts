import compiledPlans from './nativeReportQueries.json'
import { NativeReportEvaluator, type QueryNode } from './nativeReportEvaluator'
import { annualDemographicScope, annualServiceProgram, isAnnualDemographics, redundantAnnualServiceYears } from './annualDemographics'
import { EXHIBIT_E_EXITS_DQ_ID, isNativeDesDvReport, type NativeDesDvOptions } from './nativeDesDvPlan'
import { calculateNativeDesDvReport, runNativeDesDvReport } from './nativeDesDvReport'
import { currentReportDate, reportDate, reportDay } from '../desDvReport'
import { applyReportFilters, evaluateRdl, rowValue } from './rdlExpressions'
import { loadReportSnapshot, type ReportDateScope } from './reportDataverse'
import { planLegacyReport } from './reportPlan'
import { buildOvwFiscalCalendar, desExhibitEDqServedScope, usesDesExhibitEDqCalendar, usesOvwFiscalCalendar } from './ovwFiscalCalendar'
import type { ReportMappings } from './reportMappings'
import type { ExpressionContext, LegacyReport, LegacyReportResult, ReportCatalog, ReportRow } from './reportTypes'

// Offline comparison helper only. Runtime parameters are values in static plans.
export function bindReportParameters(sql: string, parameters: Record<string, unknown>): string {
  return sql.replace(/\$([A-Za-z_]\w*)/g, (_token, name: string) => { if (!(name in parameters)) throw new Error(`Report parameter ${name} is required.`); const value = parameters[name]; return value == null ? 'NULL' : typeof value === 'number' && Number.isFinite(value) ? String(value) : "'" + String(value).replaceAll("'", "''") + "'" })
}
export async function runLegacyReport(report: LegacyReport, catalog: ReportCatalog, parameters: Record<string, unknown>, mappings: ReportMappings, signal: AbortSignal, progress: (message: string) => void, nativeOptions?: NativeDesDvOptions): Promise<LegacyReportResult> {
  signal.throwIfAborted()
  if (isNativeDesDvReport(report) || report.id === EXHIBIT_E_EXITS_DQ_ID) return runNativeDesDvReport(report, parameters, mappings, signal, progress, nativeOptions)
  const asOf = currentReportDate()
  const plan = planLegacyReport(report, catalog)
  const output: LegacyReportResult = { datasets: {}, warnings: [], generatedAt: new Date().toISOString(), displayIds: {} }
  for (const [name, dataset] of Object.entries(plan.datasets)) if (dataset.unavailable) output.datasets[name] = { unavailable: dataset.unavailable }
  if (!Object.keys(plan.required).length) { output.warnings.push('All datasets require deferred reference data. No records were read and no zero totals were substituted.'); return output }
  const dateScopes: Record<string, ReportDateScope> = {}
  // Every Services-dependent dataset in these two plans filters its own service date.
  if (['acjc-caafa-shelter-annual-report-v25-0', 'dv-and-sv-quarterly-performance-snapshot-v26-2'].includes(report.id)) {
    const start = reportDay(String(parameters.ReportPeriodStart)), end = reportDay(String(parameters.ReportPeriodEnd))
    if (start !== null && end !== null) dateScopes.Services = { startField: 'DateofService', from: reportDate(start), toExclusive: reportDate(end + 1) }
  }
  // Both OVW service views require an enrollment label beginning with DVSTOP.
  // Keep all service dates so the fiscal calendar can establish first-service history.
  const defaultEnrollmentLabel = Object.entries(mappings.Services?.fields || {}).some(([name, value]) => name.toLowerCase() === 'programenrollment' && value === '$enrollmentLabel')
  const ovw = usesOvwFiscalCalendar(report)
  const acjc = report.id === 'acjc-caafa-shelter-annual-report-v25-0'
  const programPrefix = ovw ? /^DVSTOP/i : acjc ? /^CAAFA Shelter/i : usesDesExhibitEDqCalendar(report) ? /^CAAFA Outreach/i : undefined
  const serviceProgram = defaultEnrollmentLabel && isAnnualDemographics(report) ? annualServiceProgram
    : defaultEnrollmentLabel && programPrefix ? (label: string) => programPrefix.test(label) : undefined
  if (usesOvwFiscalCalendar(report)) {
    const start = reportDay(String(parameters.ReportPeriodStart)), end = reportDay(String(parameters.ReportPeriodEnd))
    if (start !== null && end !== null) {
      const range = { from: reportDate(start), toExclusive: reportDate(end + 1) }
      dateScopes.BedEnrollment = { startField: 'CheckInDate', endField: 'CheckOutDate', ...range }
      dateScopes.Helpline = { startField: 'DateOfContact', ...range }
    }
  }
  const snapshot = await loadReportSnapshot(plan.required, mappings, signal, progress, dateScopes, {}, serviceProgram, {
    serviceHistoryBoundaries: usesDesExhibitEDqCalendar(report) ? [
      (Number(asOf.slice(0, 4)) - 2) + '-01-01', (Number(asOf.slice(0, 4)) - 2) + '-07-01', (Number(asOf.slice(0, 4)) - 1) + '-07-01',
    ] : undefined,
    serviceHistoryFilter: isAnnualDemographics(report) ? (field, enrollments) => redundantAnnualServiceYears(field, enrollments, Number(parameters.fiscal_year), asOf) : undefined,
    restrictEnrollments: ovw || acjc,
    acceptsFunder: ovw ? label => label.toLowerCase() === 'ovw-late life' : undefined,
  })
  if (usesOvwFiscalCalendar(report)) {
    snapshot.tables.Ref_Dates = buildOvwFiscalCalendar(parameters, snapshot.tables.Services || [])
    delete snapshot.unavailable.Ref_Dates
    snapshot.warnings.push('OVW uses a generated October 1–September 30 fiscal calendar (fiscal year named by its ending year). Q1: Oct–Dec; Q2: Jan–Mar; Q3: Apr–Jun; Q4: Jul–Sep. Earlier source service months are included for the original first-service/yearly counting rules. No calendar records are written to Dataverse. Other agency calendars and budget/capacity data remain deferred.')
  }
  if (usesDesExhibitEDqCalendar(report)) {
    const native = await calculateNativeDesDvReport(snapshot, report, String(parameters.ReportPeriodStart), String(parameters.ReportPeriodEnd), signal, progress, nativeOptions, asOf)
    output.datasets.DES_DV_monthly_02_MCBAHours = native.datasets.DES_DV_monthly_02_MCBAHours
    output.expandCalculationRows = native.expandCalculationRows
    snapshot.warnings.push(...native.warnings.filter(message => /MCBA hours include|Missing.invalid service minutes/.test(message)))
    snapshot.tables = desExhibitEDqServedScope(snapshot.tables, parameters)
    snapshot.tables.Ref_Dates = buildOvwFiscalCalendar(parameters, snapshot.tables.Services || [], { rows: snapshot.tables.ProgramEnrollment || [], asOf })
    delete snapshot.unavailable.Ref_Dates
    snapshot.warnings.push('Exhibit E client data quality groups first-served rows by the October reporting year and the selected Month Served.')
  }
  if (isAnnualDemographics(report)) {
    delete snapshot.unavailable.Ref_Dates
    if (Object.keys(snapshot.unavailable).every(table => !plan.datasets.agency_demographics_DVSV.tables.includes(table))) {
      const scope = annualDemographicScope(snapshot.tables, parameters.fiscal_year, asOf)
      Object.assign(snapshot.tables, scope.tables)
      output.datasets.filter_fiscal_year = { rows: scope.years.map((fiscal_year, index) => ({ fiscal_year, __reportRowId: index + 1 })), columns: ['fiscal_year'] }
    }
  }
  output.recordSources = snapshot.recordSources
  output.displayIds = snapshot.displayIds; output.warnings.push(...snapshot.warnings)
  for (const [name, dataset] of Object.entries(plan.datasets)) {
    const errors = dataset.tables.map((table) => snapshot.unavailable[table]).filter(Boolean)
    if (errors.length) output.datasets[name] = { unavailable: [...new Set(errors)].join(' ') }
  }
  const evaluator = new NativeReportEvaluator(catalog, compiledPlans.queries as unknown as Record<string, QueryNode>, snapshot.tables, parameters, asOf, signal, progress)
  const contexts: ExpressionContext = { rows: [], parameters, scopes: {}, globals: { ExecutionTime: output.generatedAt, ReportName: report.title, ReportServerUrl: '', ReportFolder: 'COMPASS Reports' } }
  for (const dataset of report.datasets) {
    if (output.datasets[dataset.name]) continue
    signal.throwIfAborted(); progress(`Calculating ${dataset.name}…`)
    try {
      const query = (compiledPlans.queries as Record<string, unknown>)[report.id + ':' + dataset.name] as QueryNode | undefined
      if (!query) throw new Error('No verified native calculation plan. Recompile the report catalog before using this dataset.')
      const { rows: sourceRows, columns } = await evaluator.query(query)
      const rows = sourceRows.map((sourceRow, index) => {
        const row: ReportRow = { ...sourceRow, __reportRowId: index + 1 }
        for (const field of dataset.fields.filter((field) => field.source)) {
          if (!columns.some((column) => column.toLowerCase() === field.source.toLowerCase())) throw new Error(`RDL expects ${field.source}, but the calculation does not return it.`)
          row[field.name] = rowValue(row, field.source)
        }
        return row
      })
      contexts.scopes[dataset.name] = rows
      for (const row of rows) for (const field of dataset.fields.filter((field) => field.expression)) row[field.name] = evaluateRdl(field.expression, { ...contexts, row, rows })
      output.datasets[dataset.name] = { rows: applyReportFilters(rows, dataset.filters, { ...contexts, rows }), columns }
    } catch (error) { signal.throwIfAborted(); output.datasets[dataset.name] = { unavailable: `${dataset.name}: ${String((error as Error)?.message || error)}` } }
  }
  if (report.id === 'acjc-caafa-shelter-annual-report-v25-0') {
    // AgeAtTimeOfService groups the same in-period services by client and DOB.
    // Preserve every tie at the actual MAX date without changing either dataset.
    const ageRows = output.datasets.AgeAtTimeOfService?.rows, services = output.datasets.DVSV_Services?.rows
    if (ageRows && services) {
      const ages = new Set(ageRows)
      output.expandCalculationRows = selected => {
        const keys = new Set(selected.filter(row => ages.has(row)).map(row => JSON.stringify([row.Client_ProfileID, row.DOB, row.MaxDateOfService])))
        if (!keys.size) return selected
        return [...new Set([...selected.filter(row => !ages.has(row)), ...services.filter(row => keys.has(JSON.stringify([row.Client_ProfileID, row.DOB, row.DateOfService])))])]
      }
    }
  }
  signal.throwIfAborted()
  return output
}
