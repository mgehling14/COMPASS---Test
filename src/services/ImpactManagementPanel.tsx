import { useEffect, useMemo, useState, useRef } from 'react'
import { loadImpactClientDetails, loadImpactEnrollmentDetails, loadStaffImpact } from './impactMetrics'
import { prefetchServicesDetailRecords } from './services'
import { prefetchHelplineDetailRecords } from './helpline'
import { prefetchClientProfileDetailRecords } from './clientProfile'
import type { ImpactHelplineRecord, ImpactMetrics, ImpactPeriod, ImpactServiceRecord } from './impactMath'
import ActiveClientRoster from './ActiveClientRosterPanel'
import ServiceDrilldownPanel from './ServiceDrilldownPanel'
import ProgramImpactPanel from './ProgramImpactPanel'
import ImpactPie from './ImpactPie'
import { impactSections, type ImpactRole } from './impactAccess'
import ImpactPdfButton from './ImpactPdfButton'
import { combineImpactCalls } from './impactCallMath'
import ImpactCallRecords from './ImpactCallRecords'
import DivisionImpactPanel from './DivisionImpactPanel'
import type { ActiveRosterRow } from './activeClientRoster'

type DetailSelection = { title: string; services?: ImpactServiceRecord[]; calls?: ImpactHelplineRecord[] }
type Props = {
  staffName: string
  reportRole?: ImpactRole
  programStaff?: Record<string, string[]>
  allowedStaff?: string[]
  canViewTeamServices: boolean
  canViewProgramImpact: boolean
  programsLoading: boolean
  programsError: string
  onOpenService: (record: ImpactServiceRecord) => boolean
  onOpenHelpline: (record: ImpactHelplineRecord) => boolean
  onOpenClient: (clientId: string, recordId: string) => boolean
  canOpenClientRecords: boolean
  authorizedPrograms: string[]
  onOpenRosterClient: (row: ActiveRosterRow) => boolean
  onOpenRosterProgramEnrollment: (row: Pick<ActiveRosterRow, 'enrollmentId' | 'enrollmentRecordId'>) => boolean
  onOpenRosterService: (row: Pick<ActiveRosterRow, 'serviceId' | 'serviceRecordId'>) => boolean
  onOpenRosterBedEnrollment: (row: Pick<ActiveRosterRow, 'bedEnrollmentId' | 'bedEnrollmentRecordId'>) => boolean
}
const COLORS = ['#7d256e', '#008c99', '#096052', '#8b9c37', '#6385a1', '#9d728f', '#687c53', '#697bb3', '#9b6848', '#6c9a90']
const PERIODS: Array<{ key: ImpactPeriod; label: string }> = [
  { key: 'week', label: 'This Week' }, { key: 'month', label: 'This Month' }, { key: 'quarter', label: 'This Quarter' }, { key: 'fiscal-year', label: 'This Fiscal Year' },
]
const money = (value: number) => value.toLocaleString(undefined, { minimumFractionDigits: value % 1 ? 1 : 0, maximumFractionDigits: 1 })

export default function ImpactManagementPanel({ programStaff, staffName, reportRole = 'staff', allowedStaff, canViewTeamServices, canViewProgramImpact, programsLoading, programsError, onOpenService, onOpenHelpline, onOpenClient, canOpenClientRecords, authorizedPrograms, onOpenRosterClient, onOpenRosterProgramEnrollment, onOpenRosterService, onOpenRosterBedEnrollment }: Props) {
  const sections = impactSections(reportRole)
  const [period, setPeriod] = useState<ImpactPeriod>('month')
  const [metrics, setMetrics] = useState<ImpactMetrics | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [linkError, setLinkError] = useState('')
  const [detail, setDetail] = useState<DetailSelection | null>(null)
  const [requestedSection, setRequestedSection] = useState('')
  const [visitedSections, setVisitedSections] = useState<string[]>([])
  const personalRef = useRef<HTMLDivElement>(null), personalHeight = useRef(500)
  const activeSection = sections.includes(requestedSection) ? requestedSection : sections[0]
  const visited = (section: string) => activeSection === section || (visitedSections || []).includes(section)
  const showMy = sections.includes('my') && visited('my')
  useEffect(() => {
    if (!showMy || programsLoading || programsError) return
    const controller = new AbortController(); setLoading(true); setError(''); setLinkError('')
    void loadStaffImpact(staffName, period, controller.signal).then((result) => {
      if (controller.signal.aborted) return
      setMetrics(result)
      setLoading(false)
      void loadImpactEnrollmentDetails(result.services, controller.signal).then((enrollments) => {
        if (controller.signal.aborted) return
        const enrollmentById = new Map(enrollments.map((enrollment) => [enrollment.id, enrollment]))
        const linkedServices = result.services.map((row) => {
          const enrollment = enrollmentById.get(row.enrollmentId)
          return enrollment ? { ...row, clientId: enrollment.clientId, program: enrollment.program } : row
        })
        const clientsServed = new Set(linkedServices.map((row) => row.clientId).filter(Boolean)).size
        setMetrics((current) => current ? { ...current, services: linkedServices, calls: combineImpactCalls(linkedServices, result.calls), callCountReady: true, clientsServed, clientCountReady: true } : current)
        setDetail((current) => {
          if (!current?.services) return current
          const byId = new Map(linkedServices.map((row) => [row.id, row]))
          let changed = false
          const services = current.services.map((row) => {
            const linked = byId.get(row.id)
            if (!linked || row.clientId === linked.clientId && row.program === linked.program) return row
            changed = true
            return { ...row, clientId: linked.clientId, program: linked.program }
          })
          return changed ? { ...current, services } : current
        })
      }).catch((reason) => { if (!controller.signal.aborted) setLinkError(`Client and REACH call totals could not be completed. ${String((reason as Error)?.message || reason)}`) })
    }).catch((reason) => { if (!controller.signal.aborted) { setMetrics(null); setError(String((reason as Error)?.message || reason)); setLoading(false) } })
    return () => controller.abort()
  }, [staffName, period, showMy, programsLoading, programsError])

  useEffect(() => {
    const controller = new AbortController()
    if (detail?.services?.length) {
      void prefetchServicesDetailRecords(detail.services.slice(0, 12))
      if (canOpenClientRecords) {
        const clients = [...new Map(detail.services.filter((row) => row.clientId).map((row) => [row.clientId, { id: row.clientId, recordId: row.clientRecordId }] as const)).values()]
        void prefetchClientProfileDetailRecords(clients)
      }
      if (detail.services.some((row) => row.clientId && !row.clientName)) {
        void loadImpactClientDetails(detail.services, controller.signal).then((clients) => {
          if (controller.signal.aborted || !clients.length) return
          const clientById = new Map(clients.map((client) => [client.id, client]))
          setDetail((current) => {
            if (!current?.services) return current
            let changed = false
            const services = current.services.map((row) => {
              const client = clientById.get(row.clientId)
              if (!client || row.clientName === client.name && row.clientRecordId === client.recordId) return row
              changed = true
              return { ...row, clientRecordId: client.recordId, clientName: client.name }
            })
            return changed ? { ...current, services } : current
          })
        }).catch(() => {})
      }
    }
    if (detail?.calls?.length) {
      void prefetchHelplineDetailRecords(detail.calls.filter((row) => row.source !== 'reach-service').slice(0, 12))
      void prefetchServicesDetailRecords(detail.calls.flatMap((row) => row.services || []).slice(0, 12))
    }
    if (canOpenClientRecords && detail?.calls?.length) {
      const clients = [...new Set(detail.calls.map((row) => row.clientId).filter(Boolean))].map((id) => ({ id }))
      void prefetchClientProfileDetailRecords(clients)
    }
    return () => controller.abort()
  }, [canOpenClientRecords, detail])

  const categories = useMemo(() => {
    const map = new Map<string, number>(); for (const row of metrics?.services || []) map.set(row.category, (map.get(row.category) || 0) + row.minutes / 60)
    return [...map].map(([label, value], index) => ({ label, value, color: COLORS[index % COLORS.length] })).sort((a, b) => b.value - a.value)
  }, [metrics])
  const services = useMemo(() => {
    const map = new Map<string, number>(); for (const row of metrics?.services || []) map.set(row.service, (map.get(row.service) || 0) + 1)
    return [...map].map(([label, value], index) => ({ label, value, color: COLORS[index % COLORS.length] })).sort((a, b) => b.value - a.value)
  }, [metrics])
  useEffect(() => { if (loading || !personalRef.current) return; const element = personalRef.current; const measure = () => { const height = element.getBoundingClientRect().height; if (height > 0) personalHeight.current = height }; measure(); const observer = new ResizeObserver(measure); observer.observe(element); return () => observer.disconnect() }, [loading, metrics])
  const totalServiceCount = metrics?.services.length || 0
  const pickCategory = (category: string) => setDetail({ title: `Services · ${category}`, services: (metrics?.services || []).filter((row) => category === 'Other (view records)' ? !categories.slice(0,15).some((item) => item.label === row.category) : row.category === category) })
  const pickService = (service: string) => setDetail({ title: `Services · ${service}`, services: (metrics?.services || []).filter((row) => service === 'Other (view records)' ? !services.slice(0,15).some((item) => item.label === row.service) : row.service === service) })

  return <div className="impact-management" onKeyDown={(event) => { if (event.key === 'Escape') event.currentTarget.querySelectorAll<HTMLElement>('[data-tooltip]').forEach((element) => { element.dataset.tooltipSuppressed = 'true' }) }} onFocusCapture={(event) => { const target = (event.target as HTMLElement).closest<HTMLElement>('[data-tooltip]'); if (target) target.dataset.tooltipSuppressed = 'false' }} onMouseOver={(event) => { const target = (event.target as HTMLElement).closest<HTMLElement>('[data-tooltip]'); if (target && !(event.relatedTarget instanceof Node && target.contains(event.relatedTarget))) target.dataset.tooltipSuppressed = 'false' }}>
    <header className="impact-workspace-heading"><div><p className="eyebrow">Domestic and Sexual Violence Services</p><h1>Impact Management</h1></div></header>
    <nav className="impact-report-nav" aria-label="Impact reports" data-export-hide>{sections.map((section) => <button type="button" key={section} aria-current={activeSection === section ? 'page' : undefined} className={activeSection === section ? 'active' : ''} onClick={() => { setVisitedSections((current) => [...new Set([...current, activeSection, section])]); setRequestedSection(section); setDetail(null) }}>{({ my: 'My Impact', roster: 'Active Client Roster', drilldown: 'Service Drilldown', program: 'Program Impact', division: 'Division Impact' } as Record<string, string>)[section]}</button>)}</nav>
    {reportRole === 'manager' && visited('program') ? <div hidden={activeSection !== 'program'}><ProgramImpactPanel programStaff={programStaff} allowedStaff={allowedStaff} staffName={staffName} canViewTeam={canViewProgramImpact} authorizedPrograms={authorizedPrograms} programsLoading={programsLoading} programsError={programsError} onOpenClient={onOpenClient} onOpenProgramEnrollment={onOpenRosterProgramEnrollment} onOpenService={(row) => onOpenRosterService({ serviceId: row.id, serviceRecordId: row.recordId })} onOpenHelpline={onOpenHelpline} onOpenBed={(row) => onOpenRosterBedEnrollment({ bedEnrollmentId: row.id, bedEnrollmentRecordId: row.recordId })} /></div> : null}
    {showMy ? <section hidden={activeSection !== 'my'} id="my-impact-export" className="impact-section">
      <div className="impact-section-heading"><div><p className="eyebrow">Staff activity</p><h2>My Impact</h2></div><span className="impact-staff-label">{staffName || 'Current staff member'}</span></div>
      <div className="impact-period-picker" role="group" aria-label="My Impact reporting period">{PERIODS.map((entry) => <button key={entry.key} type="button" className={period === entry.key ? 'active' : ''} aria-pressed={period === entry.key} onClick={() => setPeriod(entry.key)}>{entry.label}</button>)}</div>
      <div className="impact-report-body" ref={personalRef} aria-busy={loading} style={{ minHeight: loading ? personalHeight.current : undefined }}>
      {loading ? <div className="panel"><p className="hint" role="status">Loading your impact for {PERIODS.find((item) => item.key === period)?.label.toLowerCase()}…</p></div> : error ? <div className="panel"><p className="error" role="alert">My Impact could not be loaded. {error}</p></div> : <>
        <ImpactPdfButton sectionId="my-impact-export" disabled={!metrics || !metrics.callCountReady} /><div className="impact-kpis">
          <button data-tooltip="Total time spent delivering services during the selected period, expressed in hours. Partial hours are included." aria-description="Total time spent delivering services during the selected period, expressed in hours. Partial hours are included." type="button" className="panel impact-kpi" onClick={() => setDetail({ title: 'Services · All service hours', services: metrics?.services || [] })}><span>Total Service Hours</span><strong>{money(metrics?.totalHours || 0)}</strong></button>
          <button data-tooltip="Number of calls handled during the selected period. Multiple services delivered during a single call do not increase the call count." aria-description="Number of calls handled during the selected period. Multiple services delivered during a single call do not increase the call count." type="button" className="panel impact-kpi" disabled={metrics?.callCountReady === false} onClick={() => setDetail({ title: 'Calls', calls: metrics?.calls || [] })}><span>Number of Calls</span><strong>{metrics?.callCountReady === false ? 'Loading…' : (metrics?.calls.length || 0).toLocaleString()}</strong></button>
          <button data-tooltip="Distinct clients who received at least one service during the selected period. Each client counts once in this total." aria-description="Distinct clients who received at least one service during the selected period. Each client counts once in this total." type="button" className="panel impact-kpi" disabled={!metrics?.clientCountReady} onClick={() => setDetail({ title: 'Clients Served', services: [...new Map<string, ImpactServiceRecord>((metrics?.services || []).filter((row) => row.clientId).map((row) => [row.clientId, row] as const)).values()] })}><span>Number of Clients Served</span><strong>{metrics?.clientCountReady ? (metrics.clientsServed || 0).toLocaleString() : 'Loading…'}</strong></button>
        </div>
        <p className="hint">Top 15 categories and services; remaining activity is grouped as Other.</p><div className="impact-charts">
          <ImpactPie limit={15} title="Service Hours by Service Category" slices={categories} total={metrics?.totalHours || 0} valueLabel={(value) => `${money(value)}h`} onPick={pickCategory} />
          <ImpactPie limit={15} title="Number of Services by Service" slices={services} total={totalServiceCount} valueLabel={(value) => Math.round(value).toLocaleString()} onPick={pickService} />
        </div>

        <p className="hint">{metrics?.calls.filter((row) => row.missingTime).length || 0} REACH contacts have missing service times and are grouped once per client/date for review.</p>
        {linkError ? <p className="error" role="alert">{linkError}</p> : null}
      </>}
      </div>
    </section> : null}
    {sections.includes('roster') && visited('roster') ? <div hidden={activeSection !== 'roster'}><ActiveClientRoster staffName={staffName} allowedStaff={allowedStaff} authorizedPrograms={authorizedPrograms} programsLoading={programsLoading} programsError={programsError} onOpenClient={onOpenRosterClient} onOpenProgramEnrollment={onOpenRosterProgramEnrollment} onOpenService={onOpenRosterService} onOpenBedEnrollment={onOpenRosterBedEnrollment} /></div> : null}
    {sections.includes('drilldown') && visited('drilldown') ? <div hidden={activeSection !== 'drilldown'}><ServiceDrilldownPanel allowedStaff={allowedStaff} staffName={staffName} canViewTeam={canViewTeamServices} authorizedPrograms={authorizedPrograms} programsLoading={programsLoading} programsError={programsError} onOpenClient={onOpenClient} onOpenProgramEnrollment={onOpenRosterProgramEnrollment} onOpenService={(row) => onOpenRosterService({ serviceId: row.id, serviceRecordId: row.recordId })} /></div> : null}
    {sections.includes('program') && reportRole !== 'manager' && visited('program') ? <div hidden={activeSection !== 'program'}><ProgramImpactPanel programStaff={programStaff} allowedStaff={allowedStaff} staffName={staffName} canViewTeam={canViewProgramImpact} authorizedPrograms={authorizedPrograms} programsLoading={programsLoading} programsError={programsError} onOpenClient={onOpenClient} onOpenProgramEnrollment={onOpenRosterProgramEnrollment} onOpenService={(row) => onOpenRosterService({ serviceId: row.id, serviceRecordId: row.recordId })} onOpenHelpline={onOpenHelpline} onOpenBed={(row) => onOpenRosterBedEnrollment({ bedEnrollmentId: row.id, bedEnrollmentRecordId: row.recordId })} /></div> : null}
    {sections.includes('division') && visited('division') ? <div hidden={activeSection !== 'division'}><DivisionImpactPanel staffName={staffName} canViewTeam={canViewProgramImpact} authorizedPrograms={authorizedPrograms} programsLoading={programsLoading} programsError={programsError} onOpenClient={onOpenClient} onOpenProgramEnrollment={onOpenRosterProgramEnrollment} onOpenService={(row) => onOpenRosterService({ serviceId: row.id, serviceRecordId: row.recordId })} onOpenHelpline={onOpenHelpline} onOpenBed={(row) => onOpenRosterBedEnrollment({ bedEnrollmentId: row.id, bedEnrollmentRecordId: row.recordId })} /></div> : null}
    {showMy && detail ? <div className="impact-dialog-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setDetail(null) }}><section className="panel impact-dialog" role="dialog" aria-modal="true" aria-labelledby="impact-dialog-title"><header className="impact-dialog-header"><div><p className="eyebrow">My Impact detail</p><h2 id="impact-dialog-title">{detail.title}</h2><p className="hint">{detail.services?.length ?? detail.calls?.length ?? 0} record(s) contribute to this selection.</p></div><button type="button" className="secondary" onClick={() => setDetail(null)}>Close</button></header>
      <div className="impact-detail-list">{detail.services ? detail.services.length ? detail.services.map((row) => <article className="impact-detail-row" key={row.id}><div className="impact-detail-primary"><strong>{row.recordId || 'Service record'}</strong><span>{row.date || 'Date not recorded'} · {row.category} · {row.service}</span><small>{row.clientName || 'Client'}{row.clientRecordId ? ` · ${row.clientRecordId}` : ''}{row.program ? ` · ${row.program}` : ''}</small></div><span className="impact-detail-hours">{money(row.minutes / 60)}h</span><button type="button" className="secondary impact-open-link" onClick={() => { if (onOpenService(row)) setDetail(null) }}>Open Service</button>{row.clientId ? <button type="button" className="secondary impact-open-link" onClick={() => { if (onOpenClient(row.clientId, row.clientRecordId)) setDetail(null) }}>Open Client</button> : null}</article>) : <p className="hint">No service records in this selection.</p> : detail.calls?.length ? <ImpactCallRecords calls={detail.calls} onOpenClient={onOpenClient} onOpenHelpline={onOpenHelpline} onOpenService={onOpenService} onClose={() => setDetail(null)} /> : <p className="hint">No call records in this period.</p>}</div>
    </section></div> : null}
  </div>
}
