import { useEffect, useRef, useState } from 'react'
import type { ImpactHelplineRecord, ImpactServiceRecord } from './impactMath'
import type { ProgramImpactBed, ProgramImpactClient, ProgramImpactSession } from './programImpactModel'
import type { ServiceDrilldownRow } from './serviceDrilldownModel'
import ServiceDrilldownTable, { type ServiceDrilldownRecordActions } from './ServiceDrilldownTable'
import SortableRecordTable from './SortableRecordTable'

export type ProgramImpactSelection = { title: string; clients?: ProgramImpactClient[]; services?: ServiceDrilldownRow[]; calls?: ImpactHelplineRecord[]; beds?: ProgramImpactBed[]; sessions?: ProgramImpactSession[] }
export type ProgramImpactActions = ServiceDrilldownRecordActions & { onOpenHelpline: (row: ImpactHelplineRecord) => boolean; onOpenBed: (row: ProgramImpactBed) => boolean }
const number = (value: number) => value.toLocaleString(undefined, { maximumFractionDigits: 2 })
export default function ProgramImpactDetail({ selection, onClose, reportLabel = 'Program Impact', ...actions }: ProgramImpactActions & { selection: ProgramImpactSelection; onClose: () => void; reportLabel?: string }) {
  const close = useRef<HTMLButtonElement>(null)
  const [error, setError] = useState('')
  const compactClients = reportLabel === 'Division Impact'
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    close.current?.focus()
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
      if (event.key === 'Tab') {
        const dialog = close.current?.closest('[role="dialog"]')
        const focusable = [...(dialog?.querySelectorAll<HTMLElement>('button:not(:disabled), summary, [tabindex="0"], select:not(:disabled), input:not(:disabled)') || [])].filter((element) => element.getClientRects().length)
        const first = focusable[0], last = focusable.at(-1)
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus() }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus() }
      }
    }
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('keydown', onKey); if (previous?.isConnected) previous.focus() }
  }, [onClose])
  function open(action: () => boolean) { const allowed = action(); if (allowed) onClose(); else setError('Your current workspace permissions do not allow opening that record.'); return allowed }
  const serviceActions = { onOpenClient: (id: string, recordId: string) => open(() => actions.onOpenClient(id, recordId)), onOpenProgramEnrollment: (row: Pick<ServiceDrilldownRow, 'enrollmentId' | 'enrollmentRecordId'>) => open(() => actions.onOpenProgramEnrollment(row)), onOpenService: (row: ImpactServiceRecord) => open(() => actions.onOpenService(row)) }
  return <div className="impact-dialog-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}><section className="panel impact-dialog program-impact-dialog" role="dialog" aria-modal="true" aria-labelledby="program-impact-detail-title">
    <header className="impact-dialog-header"><div><p className="eyebrow">{reportLabel} detail</p><h2 id="program-impact-detail-title">{selection.title}</h2><p className="hint">{(selection.clients || selection.services || selection.calls || selection.beds || selection.sessions || []).length.toLocaleString()} contributing record(s)</p></div><button type="button" className="secondary" ref={close} onClick={onClose}>Close</button></header>
    <div className="program-impact-detail-content">
      {error ? <p className="error" role="alert">{error}</p> : null}
      {selection.services ? <ServiceDrilldownTable rows={selection.services} label="Program Impact services" {...serviceActions} /> : null}
      {selection.clients ? <div className="impact-roster-table-wrap"><SortableRecordTable className="impact-roster-table"><thead><tr><th>Client Id</th><th>Client Name</th>{!compactClients ? [<th key="dob">Client DOB</th>, <th key="race">Race</th>, <th key="ethnicity">Ethnicity</th>, <th key="gender">Gender</th>, <th key="classification">Client Special Classification</th>] : null}<th>Program Enrollment</th></tr></thead><tbody>{selection.clients.map((row) => <tr key={row.id}>
        <td><button type="button" className="impact-roster-record-link" onClick={() => open(() => actions.onOpenClient(row.id, row.recordId))}>{row.recordId || 'Open Client'}</button></td><td>{row.name}</td>{!compactClients ? [<td key="dob" data-sort-value={row.dob}>{row.dob || 'Unknown/Not Reported'}</td>, <td key="race">{row.races.join('; ') || 'Unknown/Not Reported'}</td>, <td key="ethnicity">{row.ethnicity || 'Unknown/Not Reported'}</td>, <td key="gender">{row.gender || 'Unknown/Not Reported'}</td>, <td key="classification">{row.classifications.join('; ') || 'Unknown/Not Reported'}</td>] : null}<td>{row.enrollments?.map((enrollment) => <button type="button" key={enrollment.enrollmentId} className="impact-roster-record-link program-impact-enrollment-link" onClick={() => open(() => actions.onOpenProgramEnrollment(enrollment))}>{enrollment.enrollmentRecordId || 'Open Enrollment'}</button>)}</td>
      </tr>)}</tbody></SortableRecordTable></div> : null}
      {selection.calls ? <div className="impact-roster-table-wrap"><SortableRecordTable className="impact-roster-table"><thead><tr><th>Record Id</th><th>Date of Contact</th><th>Contact Time</th><th>Contact Type</th><th>Program</th><th>Client</th><th>Contributing Services</th></tr></thead><tbody>{selection.calls.map((row) => <tr key={row.id}><td>{row.source === 'reach-service' ? 'REACH PHONE contact' : <button type="button" className="impact-roster-record-link" onClick={() => open(() => actions.onOpenHelpline(row))}>{row.recordId || 'Open Helpline'}</button>}</td><td data-sort-value={row.date}>{row.date}</td><td>{row.time || (row.missingTime ? 'Time not recorded' : '')}</td><td>{row.contactType}</td><td>{row.program}</td><td>{row.clientId ? <button type="button" className="impact-roster-record-link" onClick={() => open(() => actions.onOpenClient(row.clientId, row.clientRecordId || ''))}>{row.clientName || row.clientRecordId || 'Open Client'}</button> : null}</td><td>{row.services?.map((service) => <button type="button" key={service.id} className="impact-roster-record-link program-impact-enrollment-link" onClick={() => open(() => actions.onOpenService(service))}>{service.recordId || 'Open Service'}</button>)}</td></tr>)}</tbody></SortableRecordTable></div> : null}
      {selection.beds ? <div className="impact-roster-table-wrap"><SortableRecordTable className="impact-roster-table"><thead><tr><th>Bed Enrollment</th><th>Client</th><th>Program Enrollment</th><th>Check In Date</th><th>Check Out Date</th><th>Full Stay Nights</th></tr></thead><tbody>{selection.beds.map((row) => <tr key={row.id}><td><button type="button" className="impact-roster-record-link" onClick={() => open(() => actions.onOpenBed(row))}>{row.recordId || 'Open Bed Enrollment'}</button></td><td>{row.clientId ? <button type="button" className="impact-roster-record-link" onClick={() => open(() => actions.onOpenClient(row.clientId, row.clientRecordId))}>{row.clientName || row.clientRecordId || 'Open Client'}</button> : ''}</td><td><button type="button" className="impact-roster-record-link" onClick={() => open(() => actions.onOpenProgramEnrollment(row))}>{row.enrollmentRecordId || 'Open Enrollment'}</button></td><td data-sort-value={row.checkIn}>{row.checkIn}</td><td data-sort-value={row.checkOut}>{row.checkOut || 'Open stay'}</td><td>{row.checkOut ? number((Date.parse(row.checkOut) - Date.parse(row.checkIn)) / 86_400_000) : 'Ongoing'}</td></tr>)}</tbody></SortableRecordTable></div> : null}
      {selection.sessions?.map((session) => <details className="program-impact-session" key={session.key}><summary>{session.date} · {session.detail} · {number(session.minutes / 60)} hours · {session.rows.length} attendance records{session.durationVaries ? ' · recorded durations differ' : ''}</summary><ServiceDrilldownTable rows={session.rows} label={`${session.date} ${session.detail} attendance`} {...serviceActions} /></details>)}
    </div>
  </section></div>
}
