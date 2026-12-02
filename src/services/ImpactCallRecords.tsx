import type { ImpactHelplineRecord, ImpactServiceRecord } from './impactMath'

type Props = { calls: ImpactHelplineRecord[]; onOpenClient: (id: string, recordId: string) => boolean; onOpenHelpline: (row: ImpactHelplineRecord) => boolean; onOpenService: (row: ImpactServiceRecord) => boolean; onClose: () => void }
export default function ImpactCallRecords({ calls, onOpenClient, onOpenHelpline, onOpenService, onClose }: Props) {
  return <>{calls.map((row) => <article className="impact-detail-row" key={row.id}>
    <div className="impact-detail-primary"><strong>{row.source === 'reach-service' ? 'REACH PHONE contact' : row.recordId || 'Helpline record'}</strong><span>{row.date || 'Date not recorded'} {row.time || (row.missingTime ? '(time not recorded)' : '')} · {row.contactType}{row.program ? ` · ${row.program}` : ''}</span>{row.source === 'reach-service' ? <small>{row.clientName || row.clientRecordId || 'Client'} · {row.services?.length || 0} service records · counted as one call</small> : null}</div>
    {row.clientId ? <button type="button" className="secondary impact-open-link" onClick={() => { if (onOpenClient(row.clientId, row.clientRecordId || '')) onClose() }}>Open Client</button> : null}
    {row.source === 'reach-service' ? <div className="impact-call-service-links">{row.services?.map((service) => <button key={service.id} type="button" className="secondary impact-open-link" onClick={() => { if (onOpenService(service)) onClose() }}>Open Service {service.recordId}</button>)}</div> : <button type="button" className="secondary impact-open-link" onClick={() => { if (onOpenHelpline(row)) onClose() }}>Open Helpline</button>}
  </article>)}</>
}
