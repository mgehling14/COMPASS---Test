import type { LegacyReportResult, ReportRow } from './reportTypes'
import type { ReportSnapshot } from './reportDataverse'

export type QuarterlyFamily = 'des-dv' | 'des-sv' | 'sage' | 'voca' | 'program-metrics'
export type QuarterlyPeriod = { fiscalYear: number; quarter: number; start: string; end: string; yearStart: string; calendar: string }
export type QuarterlyColumn = { key: string; label: string; numeric?: boolean }
export type QuarterlySection = { id: string; title: string; description?: string; drilldown?: (row: ReportRow, column: string) => QuarterlyDownload | undefined; columns: QuarterlyColumn[]; rows: ReportRow[]; unavailable?: string; tab: 'clients' | 'services' | 'activity' }
export type QuarterlyDownload = { id: string; title: string; description: string; rows: ReportRow[]; unavailable?: string }
export type QuarterlyMetric = { label: string; value: number | null; detail: string; download?: string }
export type QuarterlyReportResult = LegacyReportResult & { recordContext?: (row: ReportRow) => ReportRow; quarterly: { family: QuarterlyFamily; period: QuarterlyPeriod; program: string; metrics: QuarterlyMetric[]; sections: QuarterlySection[]; downloads: QuarterlyDownload[]; rules: string[] } }
export type QuarterlyInput = { family: QuarterlyFamily; period: QuarterlyPeriod; program: string; programs?: readonly string[]; snapshot: ReportSnapshot; asOf: string }
export type QuarterlyCalculation = { metrics: QuarterlyMetric[]; sections: QuarterlySection[]; downloads: QuarterlyDownload[]; rules: string[]; warnings: string[] }
