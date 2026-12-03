import { currentReportDate } from '../desDvReport'
import { quarterlyFamily, quarterlyPeriod } from './quarterlyPlan'
import { readQuarterlySnapshot } from './quarterlyRead'
import { quarterlyRecordContext, QUARTERLY_PROGRAMS } from './quarterlyShared'
import { calculateQuarterlyDes } from './quarterlyDes'
import { calculateQuarterlyVocaSage } from './quarterlyVocaSage'
import { calculateQuarterlyProgramMetrics } from './quarterlyProgramMetrics'
import type { ReportMappings } from './reportMappings'
import type { LegacyReport, ReportRow } from './reportTypes'
import type { QuarterlyCalculation, QuarterlyInput, QuarterlyReportResult } from './quarterlyTypes'

export async function calculateQuarterlyReport(input: QuarterlyInput, signal: AbortSignal, progress: (message: string, percent?: number) => void = () => {}): Promise<QuarterlyReportResult> {
  signal.throwIfAborted()
  const calculation: QuarterlyCalculation = input.family === 'des-dv' || input.family === 'des-sv'
    ? await calculateQuarterlyDes(input, signal, progress)
    : input.family === 'program-metrics' ? calculateQuarterlyProgramMetrics(input) : calculateQuarterlyVocaSage(input)
  signal.throwIfAborted()
  const datasets = Object.fromEntries(calculation.sections.map(section => [section.id, section.unavailable ? { unavailable: section.unavailable } : { rows: section.rows }]))
  return { datasets, recordContext: row => quarterlyRecordContext(input, row), generatedAt: new Date().toISOString(), displayIds: input.snapshot.displayIds, warnings: [...new Set([...input.snapshot.warnings, ...calculation.warnings])], quarterly: { family: input.family, period: input.period, program: input.program, ...calculation } }
}

export async function runQuarterlyReport(report: LegacyReport, parameters: Record<string, unknown>, mappings: ReportMappings, signal: AbortSignal, progress: (message: string, percent?: number) => void): Promise<QuarterlyReportResult> {
  const family = quarterlyFamily(report)
  if (!family) throw new Error('This report is not a supported quarterly family.')
  const period = quarterlyPeriod(family, parameters.Fiscal_Year, parameters.Quarter)
  let programs: string[] | undefined
  let program = 'All eligible programs'
  if (family === 'program-metrics') {
    const requested = Array.isArray(parameters.Program_Name) ? parameters.Program_Name : [parameters.Program_Name]
    if (!requested.length || requested.some(value => !QUARTERLY_PROGRAMS.some(name => name === value))) {
      throw new Error('Choose at least one eligible DV or SV program.')
    }
    programs = QUARTERLY_PROGRAMS.filter(name => requested.includes(name))
    program = programs.length === QUARTERLY_PROGRAMS.length ? 'All programs' : programs.join(', ')
  }
  signal.throwIfAborted(); progress('Reading eligible quarterly reporting records…', 0)
  const snapshot = await readQuarterlySnapshot({ family, period }, mappings, signal, progress)
  signal.throwIfAborted(); progress('Calculating quarterly totals and contribution records…', 90)
  return calculateQuarterlyReport({ family, period, program, programs, snapshot, asOf: currentReportDate() }, signal, progress)
}

export function quarterlySummaryRows(result: QuarterlyReportResult): ReportRow[] {
  const { quarterly } = result
  return quarterly.sections.flatMap(section => section.unavailable
    ? [{ Report: quarterly.family, FiscalYear: quarterly.period.fiscalYear, Quarter: quarterly.period.quarter, PeriodStart: quarterly.period.start, PeriodEnd: quarterly.period.end, Program: quarterly.program, Section: section.title, Status: section.unavailable }]
    : section.rows.map(row => ({ Report: quarterly.family, FiscalYear: quarterly.period.fiscalYear, Quarter: quarterly.period.quarter, PeriodStart: quarterly.period.start, PeriodEnd: quarterly.period.end, Program: quarterly.program, Section: section.title, ...row })))
}
