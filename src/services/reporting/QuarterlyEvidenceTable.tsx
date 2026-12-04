import ReportActionIcon from './ReportActionIcon'
import { downloadReportRows, reportFilename } from './downloadReportRows'
import { reportColumnLabel } from './reportColumnLabels'
import { compareReportRecords } from './reportRecordCompare'
import { useMemo, useState } from 'react'
import { reportDateDisplay } from './reportDateDisplay'
import type { QuarterlyDownload, QuarterlyReportResult } from './quarterlyTypes'
import type { ReportRow } from './reportTypes'

type RecordTarget = { source: string; id: string }
type DetailColumn = { key: string; label: string; target?: (row: ReportRow) => RecordTarget }
const client = (r: ReportRow) => ({ source: 'Client_Profile', id: String(r.ClientGUID || '') })
const enrollment = (r: ReportRow) => ({ source: 'ProgramEnrollment', id: String(r.EnrollmentGUID || '') })
const source = (r: ReportRow) => ({ source: String(r.SourceType || ''), id: String(r.SourceID || '') })
const columns: DetailColumn[] = [
  { key: 'ClientRecordID', label: 'Client ID', target: client },
  { key: 'ClientName', label: 'Client name' },
  { key: 'DateOfBirth', label: 'Client DOB' },
  { key: 'Program', label: 'Program name', target: enrollment },
  { key: 'ProgramStart', label: 'Program start date' },
  { key: 'ProgramEnd', label: 'Program end date' },
  { key: 'SourceRecordID', label: 'Source record', target: source },
  { key: 'QualifyingDate', label: 'Activity date', target: source },
  { key: 'ServiceCategory', label: 'Service category' }, { key: 'Service', label: 'Service' }, { key: 'Subservice', label: 'Subservice' },
  { key: 'Reason', label: 'Reason' }, { key: 'Contribution', label: 'Contribution' },
]
const pageSize = 100

export function QuarterlyEvidenceTable({ detail, result, onOpenRecord }: {
  detail: QuarterlyDownload; result: QuarterlyReportResult; onOpenRecord?: (sourceType: string, id: string) => void
}) {
  const [page, setPage] = useState(0)
  const [sort, setSort] = useState<{ key: string; ascending: boolean } | null>(null)
  const [search, setSearch] = useState('')
  const [hiddenColumns, setHiddenColumns] = useState<string[]>([])
  const searchable = useMemo(() => detail.rows.map(row => ({
    row,
    text: Object.values({ ...result.recordContext?.(row), ...row })
      .map(value => reportDateDisplay(value)).join(' ').toLocaleLowerCase(),
  })), [detail, result])
  const rows = useMemo(() => {
    const query = search.trim().toLocaleLowerCase()
    return query ? searchable.filter(entry => entry.text.includes(query)).map(entry => entry.row) : detail.rows
  }, [search, searchable, detail])
  const contextual = (row: ReportRow) => ({ ...result.recordContext?.(row), ...row })
  const ordered = useMemo(() => {
    if (!sort) return rows
    return rows.map(row => ({ row, value: String(row[sort.key] ?? result.recordContext?.(row)[sort.key] ?? '') }))
      .sort((a, b) => compareReportRecords(a.value, b.value) * (sort.ascending ? 1 : -1)).map(item => item.row)
  }, [rows, sort, result])
  const visible = ordered.slice(page * pageSize, (page + 1) * pageSize).map(contextual)
  const availableFields = columns.filter(c => ['ClientRecordID', 'Program', 'SourceRecordID', 'QualifyingDate', 'Contribution'].includes(c.key) || (result.recordContext && ['ClientName', 'DateOfBirth', 'ProgramStart', 'ProgramEnd'].includes(c.key)) || detail.rows.some(r => r[c.key] != null && r[c.key] !== ''))
  const fields = availableFields.filter(column => !hiddenColumns.includes(column.key))
  const numericFields = useMemo(() => new Set(columns.filter(column => detail.rows.some(row => typeof row[column.key] === 'number')).map(column => column.key)), [detail])
  if (!detail.rows.length) return <p>No contributing records in this period.</p>
  return <>
    <div className="report-drilldown-toolbar">
    <label className="report-record-search">Find a record
      <input type="search" value={search} placeholder="Client, program, record ID or date" onChange={event => { setSearch(event.target.value); setPage(0) }} />
    </label>
    <div className="report-record-actions">
      {search && <button type="button" className="report-action report-action-link" onClick={() => { setSearch(''); setPage(0) }}>Clear search</button>}
      <details className="report-download-menu" onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); event.currentTarget.open = false; event.currentTarget.querySelector('summary')?.focus() } }}><summary><ReportActionIcon name="download" /><span>Download</span></summary><div>
        <button type="button" className="report-action report-action-link" aria-label="Download all rows" disabled={!detail.rows.length} onClick={() => downloadReportRows(detail.rows.map(contextual), reportFilename(detail.title, result.quarterly.period.start + ' to ' + result.quarterly.period.end, 'All rows'), result.displayIds)}>All rows</button>
        {search && <button type="button" className="report-action report-action-link" aria-label="Download filtered rows" disabled={!rows.length} onClick={() => downloadReportRows(rows.map(contextual), reportFilename(detail.title, result.quarterly.period.start + ' to ' + result.quarterly.period.end, 'Filtered rows'), result.displayIds)}>Matching rows</button>}
      </div></details>
      <details className="report-column-chooser"><summary><ReportActionIcon name="columns" /><span>Columns ({fields.length})</span></summary><div>{availableFields.map(column => <label key={column.key}><input type="checkbox" checked={!hiddenColumns.includes(column.key)} disabled={fields.length === 1 && fields[0].key === column.key} onChange={event => setHiddenColumns(current => event.target.checked ? current.filter(key => key !== column.key) : [...current, column.key])} />{reportColumnLabel(column.label)}</label>)}</div></details>
    </div>
    <p className="hint" role="status">{rows.length.toLocaleString()} matching records of {detail.rows.length.toLocaleString()} total</p>
    </div>
    {!rows.length && <p role="status">No records match your search.</p>}
    <div className="quarterly-pager report-pager"><span>Rows {rows.length ? page * pageSize + 1 : 0}–{Math.min((page + 1) * pageSize, rows.length)} of {rows.length.toLocaleString()}</span>
      {rows.length > pageSize && <><button type="button" className="report-page-button" aria-label="Previous page" title="Previous page" disabled={page === 0} onClick={() => setPage(page - 1)}><ReportActionIcon name="back" /></button>
        <button type="button" className="report-page-button" aria-label="Next page" title="Next page" disabled={(page + 1) * pageSize >= rows.length} onClick={() => setPage(page + 1)}><ReportActionIcon name="next" /></button></>}
    </div>

    <div className="legacy-report-scroll quarterly-detail-grid" role="region" aria-label="Contributing records" tabIndex={0}><table><thead><tr>{fields.map(c => <th key={c.key} scope="col" className={numericFields.has(c.key) ? 'report-number' : undefined} aria-sort={sort?.key === c.key ? (sort.ascending ? 'ascending' : 'descending') : 'none'}>
      <button type="button" onClick={() => { setSort({ key: c.key, ascending: sort?.key === c.key ? !sort.ascending : true }); setPage(0) }}>{reportColumnLabel(c.label)} <span aria-hidden="true">{sort?.key === c.key ? (sort.ascending ? '↑' : '↓') : '↕'}</span></button>
    </th>)}</tr></thead><tbody>{visible.map((r, i) => <tr key={i}>{fields.map(c => {
      const value = r[c.key], target = c.target?.(r)
      const label = value == null || value === '' ? '—' : typeof value === 'number' ? value.toLocaleString('en-US', { maximumFractionDigits: 4 }) : reportDateDisplay(value)
      return <td key={c.key} className={typeof value === 'number' ? 'report-number' : undefined}>{onOpenRecord && target?.id && target.source && label !== '—'
        ? <button type="button" className="impact-roster-record-link" title={`Open ${label} in Compass`} onClick={() => onOpenRecord(target.source, target.id)}>{label}</button> : label}</td>
    })}</tr>)}</tbody></table></div>
  </>
}
