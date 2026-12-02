import { useCallback, useEffect, useMemo, useState } from 'react'
import type { ImpactPeriod } from './impactMath'
import { loadProgramImpact } from './programImpact'
import { summarizeProgramImpact, type ProgramImpactData } from './programImpactModel'
import ProgramImpactDetail, { type ProgramImpactActions, type ProgramImpactSelection } from './ProgramImpactDetail'
import ImpactBars from './ImpactBars'
import ImpactStaffFilter from './ImpactStaffFilter'
import ImpactPdfButton from './ImpactPdfButton'
import { combineImpactCalls } from './impactCallMath'

type Props = ProgramImpactActions & { staffName: string; canViewTeam: boolean; authorizedPrograms: string[]; programsLoading: boolean; programsError: string; allowedStaff?: string[] }
const PERIODS: Array<{ key: ImpactPeriod; label: string }> = [{ key: 'week', label: 'This Week' }, { key: 'month', label: 'This Month' }, { key: 'quarter', label: 'This Quarter' }, { key: 'fiscal-year', label: 'This Fiscal Year' }]
const number = (value: number) => value.toLocaleString(undefined, { maximumFractionDigits: 2 })
export default function ProgramImpactPanel({ allowedStaff, staffName, canViewTeam, authorizedPrograms, programsLoading, programsError, ...actions }: Props) {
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
  const staffOptions = [...new Set([...(data?.services.map((row) => row.staff) || []), ...(data?.calls.map((row) => row.staff || '').filter(Boolean) || [])])].sort()
  const filtered = useMemo(() => {
    if (!data || selectedStaff === null) return data
    const services = data.services.filter((row) => selectedStaff.includes(row.staff)), clients = new Set(services.map((row) => row.clientId))
    return { ...data, services, clients: data.clients.filter((row) => clients.has(row.id)), calls: combineImpactCalls(services, data.calls.filter((row) => row.source !== 'reach-service' && selectedStaff.includes(row.staff || ''))) }
  }, [data, selectedStaff])
  const metrics = useMemo(() => filtered ? summarizeProgramImpact(filtered) : null, [filtered])
  const pick = (selection: ProgramImpactSelection) => setDetail({ key, selection })
  const closeDetail = useCallback(() => setDetail(null), [])
  const failure = ready && error?.key === key ? error.message : ''
  if (!canViewTeam) return null
  return <section id="program-impact-export" className="impact-section program-impact" aria-labelledby="program-impact-title">
      <div className="impact-section-heading"><div><p className="eyebrow">Program activity</p><h2 id="program-impact-title">Program Impact</h2></div><span className="impact-staff-label">{program}</span></div>
      <div className="impact-roster-toolbar"><p className="hint">Program activity across staff in your authorized programs. Click any total or breakdown to see contributing records.</p><label className="impact-roster-program-filter"><span>Program</span><select value={program} disabled={!programs.length || programsLoading || !!programsError} onChange={(event) => { setSelection(event.target.value); setSelectedStaff(null) }}>{programs.map((entry) => <option key={entry} value={entry}>{entry}</option>)}</select></label></div>
      <ImpactStaffFilter options={staffOptions} selected={selectedStaff} onChange={(value) => { setSelectedStaff(value); setDetail(null) }} />
      <ImpactPdfButton sectionId="program-impact-export" disabled={!data} />
      <p className="hint">Staff selection: {selectedStaff === null ? 'All staff' : selectedStaff.join(', ') || 'None'}</p>
      <div className="impact-period-picker" role="group" aria-label="Program Impact reporting period">{PERIODS.map((entry) => <button type="button" key={entry.key} className={period === entry.key ? 'active' : ''} aria-pressed={period === entry.key} onClick={() => setPeriod(entry.key)}>{entry.label}</button>)}</div>
      {programsLoading ? <p className="hint" role="status">Loading your program access…</p> : programsError ? <p className="error" role="alert">Program access could not be loaded. {programsError}</p> : !program ? <p className="hint">No program access is assigned to your current role.</p> : null}
      {ready && !data && !failure ? <p className="hint" role="status">Loading Program Impact…</p> : null}
      {failure ? <p className="error" role="alert">Program Impact could not be loaded. {failure}</p> : null}
      {data && metrics ? <>
        <div className="impact-kpis program-impact-kpis">
          <button type="button" className="panel impact-kpi" onClick={() => pick({ title: 'Clients Served', clients: metrics.clients })}><span>Clients Served</span><strong>{number(metrics.clients.length)}</strong><small>Distinct clients with a service in this period</small></button>
          <button type="button" className="panel impact-kpi" onClick={() => pick({ title: 'Services', services: metrics.services })}><span>Number of Services</span><strong>{number(metrics.services.length)}</strong><small>View service records</small></button>
          <button type="button" className="panel impact-kpi" onClick={() => pick({ title: 'Service Hours', services: metrics.services })}><span>Service Hours</span><strong>{number(metrics.totalHours)}</strong><small>Recorded service minutes divided by 60</small></button>
          <button type="button" className="panel impact-kpi" onClick={() => pick({ title: 'Calls', calls: metrics.calls })}><span>Number of Calls</span><strong>{number(metrics.calls.length)}</strong><small>{'Helpline and REACH PHONE service contacts'}</small></button>
        </div>
        <div className="impact-charts"><ImpactBars title="Services by Service Category" items={metrics.categories} onPick={(label) => pick({ title: label === '__all__' ? 'All service categories' : label, services: label === '__all__' ? metrics.services : metrics.categories.find((item) => item.label === label)!.rows })} /><ImpactBars title="Services by Service" items={metrics.serviceTypes} onPick={(label) => pick({ title: label === '__all__' ? 'All services' : label, services: label === '__all__' ? metrics.services : metrics.serviceTypes.find((item) => item.label === label)!.rows })} /></div>
        <p className="impact-data-note">Top 15 by service count; labels include recorded service hours. REACH PHONE services count once per client, date and time. REACH Helpline records from October 1, 2026 through September 30, 2027 are also included. {metrics.calls.filter((row) => row.missingTime).length} PHONE contacts have missing service times and are grouped once per client/date for review.</p>
      </> : null}
    {ready && detail?.key === key ? <ProgramImpactDetail selection={detail.selection} onClose={closeDetail} {...actions} /> : null}
  </section>
}
