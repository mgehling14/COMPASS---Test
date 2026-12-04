import { reportDateDisplay } from './reportDateDisplay'
import { useState } from 'react'
import ReportRowsDialog, { type OpenReportRecord, type ReportRows } from './ReportRowsDialog'
import type { LegacyReportResult, ReportRow } from './reportTypes'

export function useReportCellEvidence(result: LegacyReportResult, onOpenRecord?: OpenReportRecord) {
  const [detail, setDetail] = useState<ReportRows | null>(null)
  function value(dataset: string, row: ReportRow, field: string, display: string) {
    if (!result.cellEvidence || typeof row[field] !== 'number') return display
    const label = field.replace(/([a-z])([A-Z])/g, '$1 $2')
    const title = reportDateDisplay([row.Period ?? row.Month, row.Category ?? row.Service ?? row.Measure ?? row.AbuseStatus ?? row.Relationship, label].filter(Boolean).join(' · '))
    return <button type="button" className="quarterly-link" aria-label={`View records for ${title}: ${display}`}
      onClick={() => setDetail({ title, rows: result.cellEvidence!(dataset, row, field) })}>{display}</button>
  }
  const dialog = detail && <ReportRowsDialog data={detail} displayIds={result.displayIds} openRecord={onOpenRecord} close={() => setDetail(null)} />
  return { value, dialog }
}
