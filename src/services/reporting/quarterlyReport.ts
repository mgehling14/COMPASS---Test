import { currentReportDate } from '../desDvReport'
import { quarterlyFamily, quarterlyPeriod } from './quarterlyPlan'
import { readQuarterlySnapshot } from './quarterlyRead'
import { QUARTERLY_PROGRAMS } from './quarterlyShared'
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
  return { datasets, generatedAt: new Date().toISOString(), displayIds: input.snapshot.displayIds, warnings: [...new Set([...input.snapshot.warnings, ...calculation.warnings])], quarterly: { family: input.family, period: input.period, program: input.program, ...calculation } }
}

export async function runQuarterlyReport(report: LegacyReport, parameters: Record<string, unknown>, mappings: ReportMappings, signal: AbortSignal, progress: (message: string, percent?: number) => void): Promise<QuarterlyReportResult> {
  const family = quarterlyFamily(report)
  if (!family) throw new Error('This report is not a supported quarterly family.')
  const period = quarterlyPeriod(family, parameters.Fiscal_Year, parameters.Quarter)
  const program = family === 'program-metrics' ? String(parameters.Program_Name || '') : 'All eligible programs'
  if (family === 'program-metrics' && !(QUARTERLY_PROGRAMS as readonly string[]).includes(program)) throw new Error('Choose an eligible DV or SV program.')
  signal.throwIfAborted(); progress('Reading eligible quarterly reporting records…', 0)
  const snapshot = await readQuarterlySnapshot({ family, period }, mappings, signal, progress)
  signal.throwIfAborted(); progress('Calculating quarterly totals and contribution records…', 90)
  return calculateQuarterlyReport({ family, period, program, snapshot, asOf: currentReportDate() }, signal, progress)
}

export function quarterlySummaryRows(result: QuarterlyReportResult): ReportRow[] {
  const { quarterly } = result
  return quarterly.sections.flatMap(section => section.unavailable
    ? [{ Report: quarterly.family, FiscalYear: quarterly.period.fiscalYear, Quarter: quarterly.period.quarter, PeriodStart: quarterly.period.start, PeriodEnd: quarterly.period.end, Program: quarterly.program, Section: section.title, Status: section.unavailable }]
    : section.rows.map(row => ({ Report: quarterly.family, FiscalYear: quarterly.period.fiscalYear, Quarter: quarterly.period.quarter, PeriodStart: quarterly.period.start, PeriodEnd: quarterly.period.end, Program: quarterly.program, Section: section.title, ...row })))
}
