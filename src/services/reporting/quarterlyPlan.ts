import { QUARTERLY_PROGRAMS } from './quarterlyShared'
import type { QuarterlyFamily, QuarterlyPeriod } from './quarterlyTypes'
import type { LegacyReport } from './reportTypes'

const FAMILIES = new Map<string, QuarterlyFamily>([
  ['des-dv-quarterly-report-exhibit-f-v26-3', 'des-dv'],
  ['des-sv-quarterly-report-exhibit-c-v24-2', 'des-sv'],
  ['dv-and-sv-sage-report-v26-0', 'sage'],
  ['voca-quarterly-client-data-v26-0', 'voca'],
  ['voca-quarterly-service-data-v26-0', 'voca'],
  ['program-metrics-dv-and-sv-v26-0', 'program-metrics'],
])

export function quarterlyFamily(report: Pick<LegacyReport, 'id'>): QuarterlyFamily | null {
  return FAMILIES.get(report.id) ?? null
}

export function quarterlyPeriod(family: QuarterlyFamily, yearValue: unknown, quarterValue: unknown): QuarterlyPeriod {
  if ((typeof yearValue !== 'number' && typeof yearValue !== 'string') || (typeof quarterValue !== 'number' && typeof quarterValue !== 'string')) {
    throw new Error('Choose a four-digit fiscal year and a quarter from Q1 through Q4.')
  }
  const yearText = String(yearValue ?? ''), quarterText = String(quarterValue ?? '')
  const fiscalYear = Number(yearText), quarter = Number(quarterText.replace(/^Q/, ''))
  if (!/^\d{4}$/.test(yearText) || fiscalYear < 1754 || !/^(?:Q)?[1-4]$/.test(quarterText)) {
    throw new Error('Choose a four-digit fiscal year and a quarter from Q1 through Q4.')
  }
  const july = family === 'program-metrics', startMonth = july ? 6 : 9
  const date = (month: number, day: number) => new Date(Date.UTC(fiscalYear - 1, month, day)).toISOString().slice(0, 10)
  return {
    fiscalYear, quarter, yearStart: date(startMonth, 1),
    start: date(startMonth + (quarter - 1) * 3, 1), end: date(startMonth + quarter * 3, 0),
    calendar: july ? 'July–June fiscal year' : 'October–September fiscal year',
  }
}

export function prepareQuarterlyReport(source: LegacyReport): LegacyReport {
  const family = quarterlyFamily(source)
  if (!family) return source

  const parameters: LegacyReport['parameters'] = [
    { name: 'Fiscal_Year', type: 'Integer', prompt: 'Fiscal Year (ending year)', hidden: false, values: [] },
    { name: 'Quarter', type: 'String', prompt: 'Quarter', hidden: false, values: ['Q1', 'Q2', 'Q3', 'Q4'].map((value) => ({ value, label: value })) },
  ]
  if (family === 'program-metrics') {
    parameters.push({ name: 'Program_Name', type: 'String', prompt: 'Program', hidden: false, values: QUARTERLY_PROGRAMS.map((value) => ({ value, label: value })) })
  }
  const replaced = new Set(['fiscal_year', 'quarter', 'program_name', 'reportperiodstart', 'reportperiodend'])
  return { ...source, parameters: [...parameters, ...source.parameters.filter(({ name }) => !replaced.has(name.toLowerCase()))] }
}
