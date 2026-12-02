import { useCallback, useEffect, useMemo, useState } from 'react'
import type { ImpactPeriod } from './impactMath'
import { loadDivisionImpact } from './divisionImpact'
import { summarizeDivisionImpact, type DivisionImpactData } from './divisionImpactModel'
import ProgramImpactDetail, { type ProgramImpactActions, type ProgramImpactSelection } from './ProgramImpactDetail'

type Props = ProgramImpactActions & { staffName: string; canViewTeam: boolean; authorizedPrograms: string[]; programsLoading: boolean; programsError: string }
const PERIODS: Array<{ key: ImpactPeriod; label: string }> = [{ key: 'week', label: 'This Week' }, { key: 'month', label: 'This Month' }, { key: 'quarter', label: 'This Quarter' }, { key: 'fiscal-year', label: 'This Fiscal Year' }]
const number = (value: number) => value.toLocaleString(undefined, { maximumFractionDigits: 2 })
const COLORS = ['#15766f', '#76a84a', '#d1843d', '#4f7894', '#a46783', '#8d8153']
function ProgramBars({ title, unit, rows, onPick }: { title: string; unit: string; rows: Array<{ program: string; value: number }>; onPick: (program: string) => void }) {
  const max = Math.max(1, ...rows.map((row) => row.value))
  return <section className="impact-chart-card"><header><p className="eyebrow">By program</p><h3>{title}</h3></header><div className="division-impact-bars">{rows.map((row, index) => <button type="button" key={row.program} className="division-impact-bar" aria-label={`${row.program}: ${number(row.value)} ${unit}. View records`} onClick={() => onPick(row.program)}><span>{row.program}</span><strong>{number(row.value)}</strong><span className="division-impact-bar-track" aria-hidden="true"><span style={{ width: `${row.value / max * 100}%`, background: COLORS[index % COLORS.length] }} /></span></button>)}</div></section>
}
export default function DivisionImpactPanel({ staffName, canViewTeam, authorizedPrograms, programsLoading, programsError, ...actions }: Props) {
  const [period, setPeriod] = useState<ImpactPeriod>('month')
  const programsKey = [...new Set(authorizedPrograms)].sort().join('|')
  const key = JSON.stringify([canViewTeam, programsKey, period])
  const [result, setResult] = useState<{ key: string; data: DivisionImpactData } | null>(null)
  const [error, setError] = useState<{ key: string; message: string } | null>(null)
  const [detail, setDetail] = useState<{ key: string; selection: ProgramImpactSelection } | null>(null)
  const ready = canViewTeam && !programsLoading && !programsError && !!programsKey
  useEffect(() => {
    if (!ready) return
    const controller = new AbortController()
    setResult(null); setError(null); setDetail(null)
    void loadDivisionImpact({ staffName, canViewTeam, authorizedPrograms: programsKey.split('|') }, period, controller.signal).then((data) => { if (!controller.signal.aborted) setResult({ key, data }) }).catch((reason) => { if (!controller.signal.aborted) setError({ key, message: String((reason as Error)?.message || reason) }) })
    return () => controller.abort()
  }, [ready, staffName, canViewTeam, programsKey, period, key])
  const data = ready && result?.key === key ? result.data : null
  const rows = useMemo(() => data ? summarizeDivisionImpact(data) : [], [data])
  const closeDetail = useCallback(() => setDetail(null), [])
  const pick = (selection: ProgramImpactSelection) => setDetail({ key, selection })
  const failure = ready && error?.key === key ? error.message : ''
  if (!canViewTeam) return null
  return <section className="impact-section division-impact" aria-labelledby="division-impact-title">
    <div className="impact-section-heading"><div><p className="eyebrow">Division activity</p><h2 id="division-impact-title">Division Impact</h2></div><span className="impact-staff-label">Programs available to your role</span></div>
    <div className="impact-period-picker" role="group" aria-label="Division Impact reporting period">{PERIODS.map((entry) => <button type="button" key={entry.key} className={period === entry.key ? 'active' : ''} aria-pressed={period === entry.key} onClick={() => setPeriod(entry.key)}>{entry.label}</button>)}</div>
    {programsLoading ? <p className="hint" role="status">Loading your program access…</p> : programsError ? <p className="error" role="alert">Program access could not be loaded. {programsError}</p> : !programsKey ? <p className="hint">No program access is assigned to your current role.</p> : null}
    {ready && !data && !failure ? <p className="hint" role="status">Loading Division Impact…</p> : null}
    {failure ? <p className="error" role="alert">Division Impact could not be loaded. {failure}</p> : null}
    {data ? <><div className="impact-charts division-impact-charts">
      <ProgramBars title="Clients Served by Program" unit="clients" rows={rows.map((row) => ({ program: row.program, value: row.clientsServed }))} onPick={(program) => pick({ title: `${program} · Clients Served`, clients: rows.find((row) => row.program === program)!.clients })} />
      <ProgramBars title="Service Hours by Program" unit="service hours" rows={rows.map((row) => ({ program: row.program, value: row.serviceHours }))} onPick={(program) => pick({ title: `${program} · Service Hours`, services: rows.find((row) => row.program === program)!.services })} />
      <ProgramBars title="Calls by Program" unit="calls" rows={rows.map((row) => ({ program: row.program, value: row.callCount }))} onPick={(program) => pick({ title: `${program} · Calls`, calls: rows.find((row) => row.program === program)!.calls })} />
    </div><p className="impact-data-note">Clients served are distinct clients with services in each program. A client served by multiple programs appears once in each relevant bar. Service hours use recorded minutes. REACH calls use PHONE services counted once per client per service date; other programs use Helpline records. Click any bar to view its contributing records.</p></> : null}
    {ready && detail?.key === key ? <ProgramImpactDetail reportLabel="Division Impact" selection={detail.selection} onClose={closeDetail} {...actions} /> : null}
  </section>
}
