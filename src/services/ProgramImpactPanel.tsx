import { useCallback, useEffect, useMemo, useState, useRef, type CSSProperties } from 'react'
import type { ImpactPeriod } from './impactMath'
import { loadProgramImpact } from './programImpact'
import { summarizeProgramImpact, type ProgramImpactData } from './programImpactModel'
import ProgramImpactDetail, { type ProgramImpactActions, type ProgramImpactSelection } from './ProgramImpactDetail'
import ImpactBars from './ImpactBars'
import ImpactStaffFilter from './ImpactStaffFilter'
import ImpactPdfButton from './ImpactPdfButton'
import { exportImpactReportWorkbook } from './impactWorkbook'
import { combineImpactCalls } from './impactCallMath'

type Props = ProgramImpactActions & { staffName: string; canViewTeam: boolean; authorizedPrograms: string[]; programsLoading: boolean; programsError: string; allowedStaff?: string[]; programStaff?: Record<string, string[]> }
const PERIODS: Array<{ key: ImpactPeriod; label: string }> = [{ key: 'week', label: 'This Week' }, { key: 'month', label: 'This Month' }, { key: 'quarter', label: 'This Quarter' }, { key: 'fiscal-year', label: 'This Fiscal Year' }]
const number = (value: number) => value.toLocaleString(undefined, { maximumFractionDigits: 2 })
export default function ProgramImpactPanel({ programStaff, allowedStaff, staffName, canViewTeam, authorizedPrograms, programsLoading, programsError, ...actions }: Props) {
  const [selectedStaff, setSelectedStaff] = useState<string[] | null>(null)
  const staffKey = JSON.stringify(allowedStaff)
  const [period, setPeriod] = useState<ImpactPeriod>('month')
  const [selection, setSelection] = useState('')
  const programsKey = [...new Set(authorizedPrograms)].sort().join('|')
  const programs = useMemo(() => programsKey ? programsKey.split('|') : [], [programsKey])
  const program = programs.includes(selection) ? selection : programs[0] || ''
  const key = JSON.stringify([staffName, canViewTeam, programsKey, program, period, staffKey])
  const [result, setResult] = useState<{ key: string; data: ProgramImpactData } | null>(null)
  const [error, setError] = useState<{ key: string; message: string } | null>(null)
  const [detail, setDetail] = useState<{ key: string; selection: ProgramImpactSelection } | null>(null)
  const [summaryField, setSummaryField] = useState<'category' | 'service'>('category')
  const [exportError, setExportError] = useState('')
  const contentRef = useRef<HTMLDivElement>(null), contentHeight = useRef(400)
  const ready = canViewTeam && !!program && !programsLoading && !programsError
  useEffect(() => {
    if (!ready) return
    const controller = new AbortController()
    setResult(null); setError(null); setDetail(null)
    void loadProgramImpact({ staffName, canViewTeam, allowedStaff: staffKey === undefined ? undefined : JSON.parse(staffKey), authorizedPrograms: programsKey.split('|') }, program, period, controller.signal).then((data) => {
      if (!controller.signal.aborted) setResult({ key, data })
    }).catch((reason) => { if (!controller.signal.aborted) setError({ key, message: String((reason as Error)?.message || reason) }) })
    return () => controller.abort()
  }, [ready, staffName, canViewTeam, programsKey, program, period, key, staffKey])
  const data = ready && result?.key === key ? result.data : null
  useEffect(() => { if (!data || !contentRef.current) return; const element = contentRef.current; const measure = () => { const height = element.getBoundingClientRect().height; if (height > 0) contentHeight.current = height }; measure(); const observer = new ResizeObserver(measure); observer.observe(element); return () => observer.disconnect() }, [data])
  const staffOptions = [...new Set([...(programStaff?.[program] || []).filter((name) => allowedStaff === undefined || allowedStaff.some((allowed) => allowed.trim().toLowerCase() === name.trim().toLowerCase())), ...(data?.services.map((row) => row.staff) || []), ...(data?.calls.map((row) => row.staff || '').filter(Boolean) || [])])].sort()
  const filtered = useMemo(() => {
    if (!data || selectedStaff === null) return data
    const services = data.services.filter((row) => selectedStaff.includes(row.staff)), clients = new Set(services.map((row) => row.clientId))
    return { ...data, services, clients: data.clients.filter((row) => clients.has(row.id)), calls: combineImpactCalls(services, data.calls.filter((row) => row.source !== 'reach-service' && selectedStaff.includes(row.staff || ''))) }
  }, [data, selectedStaff])
  const metrics = useMemo(() => filtered ? summarizeProgramImpact(filtered) : null, [filtered])
  const pick = (selection: ProgramImpactSelection) => setDetail({ key, selection })
  const closeDetail = useCallback(() => setDetail(null), [])
  const field = summaryField || 'category'
  const failure = ready && error?.key === key ? error.message : ''
  if (!canViewTeam) return null
  return <section id="program-impact-export" className="impact-section program-impact" style={{ '--impact-accent': program === 'REACH Center' ? '#008c99' : '#7d256e' } as CSSProperties} aria-labelledby="program-impact-title">
      <div className="impact-section-heading"><div><p className="eyebrow">Program activity</p><h2 id="program-impact-title">Program Impact</h2></div><span className="impact-staff-label">{program}</span></div>
<div className="impact-filter-toolbar"><label className="impact-roster-program-filter"><span>Program</span><select value={program} disabled={!programs.length || programsLoading || !!programsError} onChange={(event) => { setSelection(event.target.value); setSelectedStaff(null) }}>{programs.map((entry) => <option key={entry} value={entry}>{entry}</option>)}</select></label><ImpactStaffFilter options={staffOptions} selected={selectedStaff} onChange={(value) => { setSelectedStaff(value); setDetail(null) }} /><div className="impact-report-actions"><ImpactPdfButton sectionId="program-impact-export" disabled={!data} /><button type="button" className="secondary" data-export-hide disabled={!filtered} onClick={() => { setExportError(''); void exportImpactReportWorkbook({ ...filtered!, programs: [program] }, 'Program Impact.xlsx', ['Program Impact', program, `${data!.from} through ${new Date(Date.parse(`${data!.toExclusive}T00:00:00Z`) - 86400000).toISOString().slice(0, 10)}`, selectedStaff === null ? 'All permitted staff' : selectedStaff.join(', ') || 'No staff selected']).catch((reason) => setExportError(String(reason))) }}>Export to Excel</button></div><div className="impact-period-picker" role="group" aria-label="Program Impact reporting period">{PERIODS.map((entry) => <button type="button" key={entry.key} className={period === entry.key ? 'active' : ''} aria-pressed={period === entry.key} onClick={() => setPeriod(entry.key)}>{entry.label}</button>)}</div></div>
      {exportError ? <p role="alert" className="error">{exportError}</p> : null}
      <div className="impact-report-body" ref={contentRef} aria-busy={ready && !data && !failure} style={{ minHeight: ready && !data ? contentHeight.current : undefined }}>
      {programsLoading ? <p className="hint" role="status">Loading your program access…</p> : programsError ? <p className="error" role="alert">Program access could not be loaded. {programsError}</p> : !program ? <p className="hint">No program access is assigned to your current role.</p> : null}
      {ready && !data && !failure ? <p className="hint" role="status">Loading Program Impact…</p> : null}
      {failure ? <p className="error" role="alert">Program Impact could not be loaded. {failure}</p> : null}
      {data ? <p className="impact-report-context"><strong>{program}</strong> · {data.from} through {new Date(Date.parse(`${data.toExclusive}T00:00:00Z`) - 86400000).toISOString().slice(0, 10)} · {selectedStaff === null ? 'All permitted staff' : selectedStaff.join(', ') || 'No staff selected'}</p> : null}
      {data && metrics ? <>
        <div className="impact-kpis program-impact-kpis">
          <button data-tooltip="Distinct clients who received at least one service during the selected period. Each client counts once in this total." aria-description="Distinct clients who received at least one service during the selected period. Each client counts once in this total." type="button" className="panel impact-kpi" onClick={() => pick({ title: 'Clients Served', clients: metrics.clients })}><span>Clients Served</span><strong>{number(metrics.clients.length)}</strong></button>
          <button data-tooltip="Number of individual services delivered during the selected period. A client may receive several services." aria-description="Number of individual services delivered during the selected period. A client may receive several services." type="button" className="panel impact-kpi" onClick={() => pick({ title: 'Services', services: metrics.services })}><span>Number of Services</span><strong>{number(metrics.services.length)}</strong></button>
          <button data-tooltip="Total time spent delivering services during the selected period, expressed in hours. Partial hours are included." aria-description="Total time spent delivering services during the selected period, expressed in hours. Partial hours are included." type="button" className="panel impact-kpi" onClick={() => pick({ title: 'Service Hours', services: metrics.services })}><span>Service Hours</span><strong>{number(metrics.totalHours)}</strong></button>
          <button data-tooltip="Number of calls handled during the selected period. Multiple services delivered during a single call do not increase the call count." aria-description="Number of calls handled during the selected period. Multiple services delivered during a single call do not increase the call count." type="button" className="panel impact-kpi" onClick={() => pick({ title: 'Calls', calls: metrics.calls })}><span>Number of Calls</span><strong>{number(metrics.calls.length)}</strong></button>
        </div>
        <div className="impact-program-layout"><section className="impact-summary-card"><header className="impact-summary-heading"><h3>Service Summary</h3><button type="button" className="impact-text-button" data-export-hide onClick={() => pick({ title: 'All services', services: metrics.services })}>View all records</button></header><div className="impact-summary-tabs" role="group" aria-label="Service Summary breakdown" data-export-hide>{(['category', 'service'] as const).map((entry) => <button type="button" key={entry} aria-pressed={field === entry} className={field === entry ? 'active' : ''} onClick={() => setSummaryField(entry)}>{entry === 'category' ? 'By category' : 'By service'}</button>)}</div><ImpactBars title={field === 'category' ? 'Services by Service Category' : 'Services by Service'} items={field === 'category' ? metrics.categories : metrics.serviceTypes} onPick={(label) => pick({ title: label === '__all__' ? 'All services' : label, services: label === '__all__' ? metrics.services : (field === 'category' ? metrics.categories : metrics.serviceTypes).find((item) => item.label === label)?.rows || [] })} /></section><aside className="impact-chart-card impact-team-card"><h3>Staff activity</h3>{staffOptions.filter((name) => selectedStaff === null || selectedStaff.includes(name)).map((name) => { const rows = metrics.services.filter((row) => row.staff === name); return <button type="button" key={name} className="impact-team-row" aria-label={`${name || 'Staff not recorded'}: ${rows.length} services. View records`} onClick={() => pick({ title: `${name || 'Staff not recorded'}: services`, services: rows })}><span className="impact-team-avatar" aria-hidden="true">{name.split(/\s+/).map((part) => part[0]).slice(0, 2).join('')}</span><span><strong>{name || 'Staff not recorded'}</strong><small>{new Set(rows.map((row) => row.clientId).filter(Boolean)).size} clients · {number(rows.reduce((sum, row) => sum + row.minutes, 0) / 60)} hours</small></span><span className="impact-team-count">{rows.length}<small>services</small></span></button> })}</aside></div>

      </> : null}
      </div>
    {ready && detail?.key === key ? <ProgramImpactDetail selection={detail.selection} onClose={closeDetail} {...actions} /> : null}
  </section>
}
