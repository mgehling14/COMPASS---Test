import ReportActionIcon from './ReportActionIcon'
import { reportCountingUnit } from './reportCountingUnit'
import { downloadReportRows, reportFilename } from './downloadReportRows'
import { reportColumnLabel } from './reportColumnLabels'
import { compareReportRecords } from './reportRecordCompare'
import { reportRecordTarget } from './reportRecordTarget'
import { useEffect, useMemo, useRef, useState } from 'react'
import { reportDateDisplay } from './reportDateDisplay'
import type { ReportRow } from './reportTypes'

export type OpenReportRecord = (source: string, id: string) => void
export type ReportRows = { title: string; rows: ReportRow[]; columns?: string[]; grain?: 'calculation' }
const labels: Record<string, string> = {
  Client_ProfileID: 'Client ID', Client_RecordID: 'Client ID', pe_RecordID: 'Enrollment ID', peRecID: 'Enrollment ID', svcs_RecordID: 'Service ID',
  T2_RecordID: 'Source record', voca_ID: 'VOCA form', Program_Name: 'Program name', ServiceStartDate: 'Program start date',
  ServiceEndDate: 'Program end date', DateofService: 'Service date', first_name: 'First name', last_name: 'Last name', dob: 'Client DOB',
}
const heading = (field: string) => reportColumnLabel(labels[field] || field)

export default function ReportRowsDialog({ data, displayIds, recordSources, openRecord, close }: {
  data: ReportRows; displayIds: Record<string, string>; recordSources?: Record<string, string>; openRecord?: OpenReportRecord; close: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [page, setPage] = useState(0)
  const [search, setSearch] = useState('')
  const [expanded, setExpanded] = useState(false)
  const [sort, setSort] = useState<{ key: string; asc: boolean } | null>(null)
  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => element?.close()
  }, [])
  const allFields = useMemo(() => (data.columns || [...new Set(data.rows.flatMap(Object.keys))]).filter(key => !key.startsWith('__')), [data])
  const numericFields = useMemo(() => new Set(allFields.filter(field => data.rows.some(row => typeof row[field] === 'number'))), [allFields, data])
  const preferred = ['Client ID', 'First name', 'Last name', 'Client name', 'Client DOB', 'Program name', 'Program', 'Enrollment ID', 'Program start date', 'Program end date', 'Service date', 'Service ID', 'Source record']
  const compact = [...preferred.flatMap(label => allFields.filter(field => heading(field) === reportColumnLabel(label))), ...allFields]
  const fields = expanded || data.columns || allFields.length <= 12 ? allFields : [...new Set(compact)].slice(0, 12)
  const rows = useMemo(() => {
    const query = search.trim().toLocaleLowerCase()
    const matching = query ? data.rows.filter(row => Object.values(row).some(value => {
      const text = String(value ?? '')
      return (displayIds[text.toLowerCase()] || reportDateDisplay(text)).toLocaleLowerCase().includes(query)
    })) : data.rows
    if (!sort) return matching
    const value = (row: ReportRow) => String(row[sort.key] ?? '')
    return [...matching].sort((a, b) => compareReportRecords(displayIds[value(a).toLowerCase()] ?? value(a), displayIds[value(b).toLowerCase()] ?? value(b)) * (sort.asc ? 1 : -1))
  }, [sort, data, displayIds, search])
  return <dialog ref={dialog} onCancel={close} className="report-record-dialog" aria-labelledby="report-rows-heading">
    <header><h2 id="report-rows-heading">{data.title}</h2><button type="button" className="report-close" aria-label="Close" title="Close details" onClick={close}><ReportActionIcon name="close" /></button></header>
    <details className="report-counting-basis"><summary>Counting basis</summary><p className="hint">{reportCountingUnit(data.title)}</p>
    {data.grain === 'calculation' && <p className="hint">These records support the total. A client may appear in more than one row. Select a linked record to open it. Some older totals have no individual record links.</p>}</details>
    <div className="report-drilldown-toolbar">
    <label className="report-record-search">Find a record
      <input type="search" value={search} placeholder="Client, program, record ID or date" onChange={event => { setSearch(event.target.value); setPage(0) }} />
    </label>
    <div className="report-record-actions">
      {search && <button type="button" className="report-action report-action-link" onClick={() => { setSearch(''); setPage(0) }}>Clear search</button>}
      <details className="report-download-menu" onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); event.currentTarget.open = false; event.currentTarget.querySelector('summary')?.focus() } }}><summary><ReportActionIcon name="download" /><span>Download</span></summary><div>
        <button type="button" className="report-action report-action-link" aria-label="Download all rows" disabled={!data.rows.length} onClick={() => downloadReportRows(data.rows, reportFilename(data.title, '', 'All rows'), displayIds)}>All rows</button>
        {search && <button type="button" className="report-action report-action-link" aria-label="Download filtered rows" disabled={!rows.length} onClick={() => downloadReportRows(rows, reportFilename(data.title, '', 'Filtered rows'), displayIds)}>Matching rows</button>}
      </div></details>
    </div>
    <p className="hint" role="status">{rows.length.toLocaleString()} matching records of {data.rows.length.toLocaleString()} total</p>
    </div>
    <div className="report-drilldown-meta"><p>{rows.length ? `Rows ${page * 50 + 1}–${Math.min((page + 1) * 50, rows.length)} of ${rows.length.toLocaleString()}` : search ? 'No records match your search.' : 'No contributing records.'}</p>
    {!data.columns && allFields.length > 12 && <button type="button" className="report-action report-action-link report-column-toggle" aria-expanded={expanded} onClick={() => setExpanded(value => !value)}><ReportActionIcon name="columns" /><span>{expanded ? 'Key columns' : `All ${allFields.length} columns`}</span></button>}
    </div>
    {rows.length > 0 && <div className="legacy-report-scroll quarterly-detail-grid" role="region" aria-label="Contributing records" tabIndex={0}><table><thead><tr>{fields.map(field => <th key={field} scope="col" className={numericFields.has(field) ? 'report-number' : undefined} aria-sort={sort?.key === field ? (sort.asc ? 'ascending' : 'descending') : 'none'}>
      <button type="button" onClick={() => { setSort({ key: field, asc: sort?.key === field ? !sort.asc : true }); setPage(0) }}>{heading(field)} <span aria-hidden="true">{sort?.key === field ? (sort.asc ? '↑' : '↓') : '↕'}</span></button></th>)}</tr></thead>
      <tbody>{rows.slice(page * 50, (page + 1) * 50).map((row, index) => <tr key={index}>{fields.map(field => {
        const value = String(row[field] ?? '')
        const label = displayIds[value.toLowerCase()] || reportDateDisplay(value) || '—'
        const target = reportRecordTarget(field, value, recordSources)
        return <td key={field} className={typeof row[field] === 'number' ? 'report-number' : undefined}>{target && openRecord ? <button type="button" className="impact-roster-record-link" onClick={() => openRecord(target.source, target.id)}>{label}</button> : label}</td>
      })}</tr>)}</tbody></table></div>}
    {rows.length > 50 && <footer className="report-pager" aria-label="Record pages"><button type="button" className="report-page-button" aria-label="Previous page" title="Previous page" disabled={!page} onClick={() => setPage(page - 1)}><ReportActionIcon name="back" /></button><span aria-live="polite" aria-label={`Page ${page + 1} of ${Math.ceil(rows.length / 50)}`}>{page + 1} / {Math.ceil(rows.length / 50)}</span><button type="button" className="report-page-button" aria-label="Next page" title="Next page" disabled={(page + 1) * 50 >= rows.length} onClick={() => setPage(page + 1)}><ReportActionIcon name="next" /></button></footer>}
  </dialog>
}
