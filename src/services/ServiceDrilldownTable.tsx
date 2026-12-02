import { useEffect, useId, useRef, useState, type CSSProperties } from 'react'
import SortableRecordTable from './SortableRecordTable'
import type { ServiceDrilldownRow } from './serviceDrilldownModel'
import type { ImpactServiceRecord } from './impactMath'

export type ServiceDrilldownRecordActions = {
  onOpenClient: (clientId: string, recordId: string) => boolean
  onOpenProgramEnrollment: (row: Pick<ServiceDrilldownRow, 'enrollmentId' | 'enrollmentRecordId'>) => boolean
  onOpenService: (row: ImpactServiceRecord) => boolean
}
const serviceHours = (value: number) => value.toLocaleString(undefined, { maximumFractionDigits: 2 })
function formatDate(value: string) {
  if (!value) return ''
  const [year, month, day] = value.split('-').map(Number)
  return new Date(year, month - 1, day).toLocaleDateString()
}
const columns = ['Staff', 'Client Id', 'Client Name', 'Program Name', 'Program Start Date', 'Program End Date', 'Date of Service', 'Service Category', 'Service', 'Service Detail', 'Funder', 'Service Hours', 'Service Notes']

export default function ServiceDrilldownTable({ rows, label, onOpenClient, onOpenProgramEnrollment, onOpenService }: ServiceDrilldownRecordActions & { rows: ServiceDrilldownRow[]; label: string }) {
  const [openNotes, setOpenNotes] = useState<Set<string>>(new Set())
  const [actionError, setActionError] = useState('')
  const [viewportWidth, setViewportWidth] = useState(0)
  const viewport = useRef<HTMLDivElement>(null)
  const notesPrefix = useId()
  useEffect(() => {
    const element = viewport.current
    if (!element) return
    const update = () => setViewportWidth(element.clientWidth)
    update()
    const observer = new ResizeObserver(update)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  function openRecord(action: () => boolean) {
    setActionError(action() ? '' : 'Your current workspace permissions do not allow opening that record.')
  }
  function recordButton(value: string, recordLabel: string, action: () => boolean) {
    return <button type="button" className="impact-roster-record-link" title={`Open ${recordLabel} in COMPASS`} onClick={() => openRecord(action)}>{value}</button>
  }
  const byId = new Map(rows.map((row) => [row.id, row]))
  return <>
    {actionError ? <p className="error" role="alert">{actionError}</p> : null}
    <div className="impact-roster-table-wrap" ref={viewport} role="region" aria-label={label} tabIndex={0} style={{ '--impact-service-viewport-width': viewportWidth ? `${viewportWidth}px` : '75vw' } as CSSProperties}>
      <SortableRecordTable className="impact-roster-table impact-service-table" renderRowDetail={(element) => {
        const row = byId.get(String((element.props as { 'data-service-id'?: string })['data-service-id']))
        return row && openNotes.has(row.id) ? <tr key={`notes-${row.id}`} className="impact-service-note-row"><td colSpan={columns.length} className="impact-service-note-detail"><div id={`${notesPrefix}-${row.id}`} className="impact-service-note-content" role="region" aria-label={`Service notes for ${row.recordId || row.clientName || row.id}`}><strong>Service Notes · {row.clientName || row.clientRecordId || 'Client'} · {formatDate(row.date)}</strong><p>{row.notes}</p></div></td></tr> : null
      }}>
        <thead><tr>{columns.map((column) => <th scope="col" key={column}>{column}</th>)}</tr></thead>
        <tbody>{rows.map((row) => <tr key={row.id} data-service-id={row.id}>
          <td>{row.staff || 'Staff not recorded'}</td>
          <td data-sort-value={row.clientRecordId}>{row.clientId ? recordButton(row.clientRecordId || 'Open Client', 'Client Profile', () => onOpenClient(row.clientId, row.clientRecordId)) : row.clientRecordId}</td>
          <td data-sort-value={row.clientName}>{row.clientId ? recordButton(row.clientName || 'Client name unavailable', 'Client Profile', () => onOpenClient(row.clientId, row.clientRecordId)) : row.clientName}</td>
          <td>{row.enrollmentId ? recordButton(row.program, 'Program Enrollment', () => onOpenProgramEnrollment(row)) : row.program}</td>
          <td data-sort-value={row.programStartDate}>{formatDate(row.programStartDate)}</td><td data-sort-value={row.programEndDate}>{formatDate(row.programEndDate)}</td>
          <td data-sort-value={row.date}>{recordButton(formatDate(row.date) || 'Open Service', 'Service', () => onOpenService(row))}</td>
          <td>{row.category}</td><td>{row.service}</td><td>{row.serviceDetail}</td><td>{row.funder}</td><td data-sort-value={row.minutes / 60}>{serviceHours(row.minutes / 60)}</td>
          <td data-sort-value={row.notes}>{row.notes ? <button type="button" className="impact-roster-record-link" aria-expanded={openNotes.has(row.id)} aria-controls={`${notesPrefix}-${row.id}`} aria-label={`${openNotes.has(row.id) ? 'Hide' : 'Show'} service notes for ${row.recordId || row.clientName || row.id}`} onClick={() => setOpenNotes((current) => { const next = new Set(current); if (next.has(row.id)) next.delete(row.id); else next.add(row.id); return next })}>{openNotes.has(row.id) ? 'Hide notes' : 'Show notes'}</button> : 'No notes'}</td>
        </tr>)}</tbody>
      </SortableRecordTable>
    </div>
  </>
}
