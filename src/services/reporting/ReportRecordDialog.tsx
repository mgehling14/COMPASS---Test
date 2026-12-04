import ReportActionIcon from './ReportActionIcon'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { PrintRecordDetail } from '../recordPrinting'

export type ReportRecordAccess = {
  label: string
  load: (id: string) => Promise<{ id: string; recordId: string; values: Record<string, string | undefined> }>
  render: (detail: PrintRecordDetail) => ReactNode
}

function RecordDetails({ access, id }: { access: ReportRecordAccess; id: string }) {
  const [detail, setDetail] = useState<PrintRecordDetail>()
  const [error, setError] = useState('')
  const load = access.load
  useEffect(() => {
    let active = true
    load(id).then(record => {
      if (record.id.toLowerCase() !== id.toLowerCase()) throw new Error('Record identity mismatch')
      if (active) setDetail({ ...record, values: Object.fromEntries(Object.entries(record.values).map(([key, value]) => [key, value ?? ''])) })
    }).catch(() => { if (active) setError('Compass could not open this record. It may have moved or your access may have changed.') })
    return () => { active = false }
  }, [id, load])
  if (error) return <p role="alert">{error}</p>
  return detail ? <><p>{detail.recordId}</p>{access.render(detail)}</> : <progress aria-label="Opening record" />
}

export default function ReportRecordDialog({ access, id, close }: { access?: ReportRecordAccess; id: string; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => element?.close()
  }, [])
  return <dialog className="report-record-dialog" ref={dialog} onCancel={close} aria-labelledby="report-record-heading">
    <header><h2 id="report-record-heading">{access?.label || 'Record'}</h2><button type="button" className="report-action report-action-link report-record-back" aria-label="Back to records" onClick={close} autoFocus><ReportActionIcon name="back" /><span>Records</span></button></header>
    {access ? <RecordDetails key={id} access={access} id={id} /> : <p role="alert">Your role does not have access to this record.</p>}
  </dialog>
}
