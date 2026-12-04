import { reportCsv } from '../desDvReport'
import { reportColumnLabel } from './reportColumnLabels'
import { reportDateDisplay } from './reportDateDisplay'
import type { ReportRow } from './reportTypes'

export function reportFilename(title: string, period: string, suffix: string) {
  return [title, period, suffix].filter(Boolean).join(' - ').replace(/[<>:"/\\|?*\x00-\x1f]/g, '-')
}
export function downloadReportRows(rows: ReportRow[], filename: string, ids: Record<string, string> = {}) {
  const fields = [...new Set(rows.flatMap(Object.keys))].filter(key => !key.startsWith('__'))
  const csv = reportCsv([fields.map(reportColumnLabel), ...rows.map(row => fields.map(field => {
    const raw = String(row[field] ?? '')
    return ids[raw.toLowerCase()] || reportDateDisplay(raw)
  }))])
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename.endsWith('.csv') ? filename : filename + '.csv'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
