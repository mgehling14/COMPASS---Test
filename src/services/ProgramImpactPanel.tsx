import { useCallback, useEffect, useMemo, useState } from 'react'
import type { ImpactPeriod } from './impactMath'
import { loadProgramImpact } from './programImpact'
import { programHasBeds, programHasGroups, summarizeProgramImpact, type ProgramImpactData } from './programImpactModel'
import ProgramImpactDetail, { type ProgramImpactActions, type ProgramImpactSelection } from './ProgramImpactDetail'

type Props = ProgramImpactActions & { staffName: string; canViewTeam: boolean; authorizedPrograms: string[]; programsLoading: boolean; programsError: string }
const PERIODS: Array<{ key: ImpactPeriod; label: string }> = [{ key: 'week', label: 'This Week' }, { key: 'month', label: 'This Month' }, { key: 'quarter', label: 'This Quarter' }, { key: 'fiscal-year', label: 'This Fiscal Year' }]
const number = (value: number) => value.toLocaleString(undefined, { maximumFractionDigits: 2 })
const COLORS = ['#15766f', '#76a84a', '#d1843d', '#4f7894', '#a46783']
function Breakdown({ title, items, onPick }: { title: string; items: Array<{ label: string; value: number; hours?: number }>; onPick: (label: string) => void }) {
  const max = Math.max(1, ...items.map((item) => item.value))
  return <section className="impact-chart-card program-impact-breakdown"><header><p className="eyebrow">Breakdown</p><h3>{title}</h3></header>{items.length ? <div className="program-impact-bars">{items.map((item, index) => <button key={item.label} type="button" className="program-impact-bar" onClick={() => onPick(item.label)} aria-label={`${item.label}: ${number(item.value)}${item.hours === undefined ? ' clients' : ` services, ${number(item.hours)} hours`}. View records`}><span className="program-impact-bar-label">{item.label}</span><strong>{number(item.value)}{item.hours === undefined ? '' : ` services · ${number(item.hours)}h`}</strong><span className="program-impact-bar-track" aria-hidden="true"><span style={{ width: `${item.value / max * 100}%`, background: COLORS[index % COLORS.length] }} /></span></button>)}</div> : <p className="hint">No records in this period.</p>}</section>
}
export default function ProgramImpactPanel({ staffName, canViewTeam, authorizedPrograms, programsLoading, programsError, ...actions }: Props) {
  const [expanded, setExpanded] = useState(false)
  const [period, setPeriod] = useState<ImpactPeriod>('month')
  const [selection, setSelection] = useState('')
  const programsKey = [...new Set(authorizedPrograms)].sort().join('|')
  const programs = useMemo(() => programsKey ? programsKey.split('|') : [], [programsKey])
  const program = programs.includes(selection) ? selection : programs[0] || ''
  const key = JSON.stringify([staffName, canViewTeam, programsKey, program, period])
  const [result, setResult] = useState<{ key: string; data: ProgramImpactData } | null>(null)
  const [error, setError] = useState<{ key: string; message: string } | null>(null)
  const [detail, setDetail] = useState<{ key: string; selection: ProgramImpactSelection } | null>(null)
  const ready = !!program && !programsLoading && !programsError
  useEffect(() => {
    if (!expanded || !ready) return
    const controller = new AbortController()
    setResult(null); setError(null); setDetail(null)
    void loadProgramImpact({ staffName, canViewTeam, authorizedPrograms: programsKey.split('|') }, program, period, controller.signal).then((data) => {
      if (!controller.signal.aborted) setResult({ key, data })
    }).catch((reason) => { if (!controller.signal.aborted) setError({ key, message: String((reason as Error)?.message || reason) }) })
    return () => controller.abort()
  }, [expanded, ready, staffName, canViewTeam, programsKey, program, period, key])
  const data = ready && result?.key === key ? result.data : null
  const metrics = useMemo(() => data ? summarizeProgramImpact(data) : null, [data])
  const pick = (selection: ProgramImpactSelection) => setDetail({ key, selection })
  const closeDetail = useCallback(() => setDetail(null), [])
  const failure = ready && error?.key === key ? error.message : ''
  return <details className="impact-roster panel program-impact" onToggle={(event) => { if (event.target === event.currentTarget) setExpanded(event.currentTarget.open) }}>
    <summary>Program Impact</summary>
    <div className="impact-roster-content">
      <div className="impact-roster-toolbar"><p className="hint">{canViewTeam ? 'Program activity across staff in your authorized programs.' : 'Your related activity within your authorized programs.'} Click any total or breakdown to see contributing records.</p><label className="impact-roster-program-filter"><span>Program</span><select value={program} disabled={!programs.length || programsLoading || !!programsError} onChange={(event) => setSelection(event.target.value)}>{programs.map((entry) => <option key={entry} value={entry}>{entry}</option>)}</select></label></div>
      <div className="impact-period-picker" role="group" aria-label="Program Impact reporting period">{PERIODS.map((entry) => <button type="button" key={entry.key} className={period === entry.key ? 'active' : ''} aria-pressed={period === entry.key} onClick={() => setPeriod(entry.key)}>{entry.label}</button>)}</div>
      {programsLoading ? <p className="hint" role="status">Loading your program access…</p> : programsError ? <p className="error" role="alert">Program access could not be loaded. {programsError}</p> : !program ? <p className="hint">No program access is assigned to your current role.</p> : null}
      {ready && expanded && !data && !failure ? <p className="hint" role="status">Loading Program Impact…</p> : null}
      {failure ? <p className="error" role="alert">Program Impact could not be loaded. {failure}</p> : null}
      {data && metrics ? <>
        <div className="impact-kpis program-impact-kpis">
          <button type="button" className="panel impact-kpi" onClick={() => pick({ title: 'Clients Served', clients: metrics.clients })}><span>Clients Served</span><strong>{number(metrics.clients.length)}</strong><small>Distinct clients with a service in this period</small></button>
          <button type="button" className="panel impact-kpi" onClick={() => pick({ title: 'Services', services: metrics.services })}><span>Number of Services</span><strong>{number(metrics.services.length)}</strong><small>View service records</small></button>
          <button type="button" className="panel impact-kpi" onClick={() => pick({ title: 'Service Hours', services: metrics.services })}><span>Service Hours</span><strong>{number(metrics.totalHours)}</strong><small>Recorded service minutes divided by 60</small></button>
          <button type="button" className="panel impact-kpi" onClick={() => pick({ title: 'Calls', calls: metrics.calls })}><span>Number of Calls</span><strong>{number(metrics.calls.length)}</strong><small>Helpline records by date of contact</small></button>
          {programHasBeds(program) ? <>
            <button type="button" className="panel impact-kpi" onClick={() => pick({ title: 'Bed Nights — Contributing Stays', beds: metrics.bed.occupied })}><span>Bed Nights</span><strong>{number(metrics.bed.bedNights)}</strong><small>Occupied nights within the period, through last night</small></button>
            <button type="button" className="panel impact-kpi" onClick={() => pick({ title: 'Average Length of Stay — Completed Stays', beds: metrics.bed.completed })}><span>Average Length of Stay</span><strong>{metrics.bed.averageStay === null ? '—' : `${number(metrics.bed.averageStay)} nights`}</strong><small>{metrics.bed.completed.length} completed stays checked out in this period</small></button>
          </> : null}
          {programHasGroups(program) ? <>
            <button type="button" className="panel impact-kpi" onClick={() => pick({ title: 'REACH Group Sessions', sessions: metrics.sessions })}><span>Group Sessions</span><strong>{number(metrics.sessions.length)}</strong><small>Distinct Support Groups sessions</small></button>
            <button type="button" className="panel impact-kpi" onClick={() => pick({ title: 'REACH Group Hours', sessions: metrics.sessions })}><span>Group Hours</span><strong>{number(metrics.groupHours)}</strong><small>Session duration counted once per group</small></button>
          </> : null}
        </div>
        <p className="impact-data-note">Age as of {metrics.asOf}. Race and special classification can include more than one selection per client, so those breakdowns can exceed the distinct client total. Missing values remain visible as unknown.</p>
        <div className="impact-charts">{metrics.demographics.map((chart) => <Breakdown key={chart.title} title={chart.title} items={chart.items} onPick={(label) => pick({ title: `${chart.title} · ${label}`, clients: chart.items.find((item) => item.label === label)!.rows })} />)}</div>
        <div className="impact-charts"><Breakdown title="Services by Service Category" items={metrics.categories} onPick={(label) => pick({ title: `Services · ${label}`, services: metrics.categories.find((item) => item.label === label)!.rows })} /><Breakdown title="Services by Service" items={metrics.serviceTypes} onPick={(label) => pick({ title: `Services · ${label}`, services: metrics.serviceTypes.find((item) => item.label === label)!.rows })} /></div>
        {!programHasBeds(program) ? <Breakdown title="Referral Destinations" items={metrics.referrals} onPick={(label) => pick({ title: `Referrals · ${label}`, services: metrics.referrals.find((item) => item.label === label)!.rows })} /> : <p className="impact-data-note">Bed nights exclude checkout day and future nights. Overlapping stays for the same client are counted once per night. Average stay uses full check-in-to-checkout durations for completed stays checked out in this period. {metrics.bed.invalid.length ? `${metrics.bed.invalid.length} bed records have invalid or missing stay dates and were excluded.` : ''}</p>}
        {programHasGroups(program) ? <p className="impact-data-note">Groups use Support Groups service records, distinct by program, service date, category, service, and additional service detail (for example RISE). Each session uses the longest recorded attendance duration once; {metrics.sessions.filter((session) => session.durationVaries).length} sessions have differing durations for review. Separate sessions with the same fields on the same date count as one. REACH calls use historical SV Helpline records.</p> : null}
      </> : null}
    </div>
    {expanded && ready && detail?.key === key ? <ProgramImpactDetail selection={detail.selection} onClose={closeDetail} {...actions} /> : null}
  </details>
}
