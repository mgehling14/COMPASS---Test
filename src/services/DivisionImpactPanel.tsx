import { useCallback, useEffect, useMemo, useState } from 'react'
import type { ImpactPeriod } from './impactMath'
import { loadDivisionImpact } from './divisionImpact'
import { summarizeDivisionImpact, type DivisionImpactData } from './divisionImpactModel'
import { programImpactAge, type ProgramImpactClient } from './programImpactModel'
import ProgramImpactDetail, { type ProgramImpactActions, type ProgramImpactSelection } from './ProgramImpactDetail'
import ImpactBars from './ImpactBars'
import ImpactPie from './ImpactPie'
import ImpactPdfButton from './ImpactPdfButton'
import { exportServiceWorkbook } from './impactWorkbook'
import { divisionCohorts } from './impactCohorts'
type Props = ProgramImpactActions & { staffName: string; canViewTeam: boolean; authorizedPrograms: string[]; programsLoading: boolean; programsError: string }
const PERIODS: Array<{ key: ImpactPeriod; label: string }> = [{ key: 'week', label: 'This Week' }, { key: 'month', label: 'This Month' }, { key: 'quarter', label: 'This Quarter' }, { key: 'fiscal-year', label: 'This Fiscal Year' }]
const number = (value: number) => value.toLocaleString(undefined, { maximumFractionDigits: 2 })
const COLORS = ['#7d256e', '#008c99', '#8b9c37', '#6385a1', '#9d728f', '#096052']
export default function DivisionImpactPanel({ staffName, canViewTeam, authorizedPrograms, programsLoading, programsError, ...actions }: Props) {
  const [period, setPeriod] = useState<ImpactPeriod>('month')
  const [selectedPrograms, setSelectedPrograms] = useState<string[] | null>(null)
  const programs = [...new Set(authorizedPrograms)].sort(), programsKey = programs.join('|')
  const selected = selectedPrograms === null ? programs : programs.filter((program) => selectedPrograms.includes(program)), selectedKey = selected.join('|')
  const key = JSON.stringify([canViewTeam, programsKey, selectedKey, period])
  const [result, setResult] = useState<{ key: string; data: DivisionImpactData } | null>(null)
  const [error, setError] = useState<{ key: string; message: string } | null>(null)
  const [detail, setDetail] = useState<{ key: string; selection: ProgramImpactSelection } | null>(null)
  const [comparison, setComparison] = useState<'clients' | 'services' | 'hours' | 'calls'>('clients')
  const [exportError, setExportError] = useState('')
  const kind = comparison || 'clients'
  const ready = canViewTeam && !programsLoading && !programsError && !!selectedKey
  useEffect(() => {
    if (!ready) return
    const controller = new AbortController(); setResult(null); setError(null); setDetail(null)
    void loadDivisionImpact({ staffName, canViewTeam, authorizedPrograms: selectedKey.split('|') }, period, controller.signal).then((data) => { if (!controller.signal.aborted) setResult({ key, data }) }).catch((reason) => { if (!controller.signal.aborted) setError({ key, message: String((reason as Error)?.message || reason) }) })
    return () => controller.abort()
  }, [ready, staffName, canViewTeam, selectedKey, period, key])
  const data = ready && result?.key === key ? result.data : null
  const rows = useMemo(() => data ? summarizeDivisionImpact(data) : [], [data])
  const clients = data?.clients || [], services = data?.services || [], calls = data?.calls || []
  const closeDetail = useCallback(() => setDetail(null), [])
  const pick = (selection: ProgramImpactSelection) => setDetail({ key, selection })
  const failure = ready && error?.key === key ? error.message : ''
  const groups = (values: string[], getClients: (label: string) => ProgramImpactClient[]) => values.map((label, index) => ({ label, value: getClients(label).length, color: COLORS[index % COLORS.length] }))
  const now = new Date(), today = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`, lastDay = data ? new Date(Date.parse(`${data.toExclusive}T00:00:00Z`) - 86400000).toISOString().slice(0, 10) : today, asOf = lastDay < today ? lastDay : today
  const ages = ['Youth (17 and under)', 'Adult (18–49)', 'Elder Adults (50+)', 'Unknown/Not Reported']
  const gender = (client: ProgramImpactClient) => client.gender || 'Unknown/Not Reported'
  const classifications = (client: ProgramImpactClient) => client.classifications.length ? client.classifications : ['Unknown/Not Reported']
  const breakdown = (field: 'category' | 'service') => [...new Set(services.map((row) => row[field]))].map((label) => { const subset = services.filter((row) => row[field] === label); return { label, value: subset.length, hours: subset.reduce((sum, row) => sum + row.minutes, 0) / 60 } })
  const outcomes = [...new Set(calls.flatMap((row) => row.outcomes?.length ? row.outcomes : ['Not recorded']))].map((label) => ({ label, value: calls.filter((row) => (row.outcomes?.length ? row.outcomes : ['Not recorded']).includes(label)).length }))
  const cohorts = data ? divisionCohorts(data) : []
  if (!canViewTeam) return null
  return <section id="division-impact-export" className="impact-section division-impact" aria-labelledby="division-impact-title">
    <div className="impact-section-heading"><div><p className="eyebrow">Domestic and Sexual Violence Services</p><h2 id="division-impact-title">Division Impact</h2></div><div className="impact-report-actions"><ImpactPdfButton sectionId="division-impact-export" disabled={!data} /><button type="button" className="secondary" data-export-hide disabled={!data} onClick={() => { setExportError(''); void exportServiceWorkbook(services, 'Division Impact.xlsx', ['Division Impact', `${data!.from} through ${lastDay}`, selected.join(', ')]).catch((reason) => setExportError(String(reason))) }}>Export services to Excel</button></div></div>
    <details className="impact-staff-filter" data-export-hide><summary>Programs: {selectedPrograms === null ? 'All programs' : `${selected.length} selected`}</summary><div className="impact-staff-options"><button type="button" onClick={() => setSelectedPrograms(null)}>All programs</button>{programs.map((program) => <label key={program}><input type="checkbox" checked={selected.includes(program)} onChange={(event) => setSelectedPrograms(event.target.checked ? [...selected, program] : selected.filter((entry) => entry !== program))} />{program}</label>)}</div></details>
    <p className="hint">Programs: {selected.join(', ') || 'None'}</p>
    <div className="impact-period-picker" role="group" aria-label="Division Impact reporting period">{PERIODS.map((entry) => <button type="button" key={entry.key} className={period === entry.key ? 'active' : ''} aria-pressed={period === entry.key} onClick={() => setPeriod(entry.key)}>{entry.label}</button>)}</div>
    {programsLoading ? <p className="hint" role="status">Loading your program access…</p> : programsError ? <p className="error" role="alert">Program access could not be loaded. {programsError}</p> : !selectedKey ? <p className="hint">Select at least one program.</p> : null}
    {ready && !data && !failure ? <p className="hint" role="status">Loading Division Impact…</p> : null}
    {failure ? <p className="error" role="alert">Division Impact could not be loaded. {failure}</p> : null}
    {exportError ? <p role="alert" className="error">{exportError}</p> : null}
    {data ? <p className="impact-report-context">{data.from} through {lastDay} · {selected.join(', ')}</p> : null}
    {data ? <>
      <div className="impact-kpis division-impact-kpis"><button className="panel impact-kpi" type="button" onClick={() => pick({ title: 'Clients Served', clients })}><span>Clients Served</span><strong>{number(clients.length)}</strong></button><button className="panel impact-kpi" type="button" onClick={() => pick({ title: 'Service Counts', services })}><span>Service Counts</span><strong>{number(services.length)}</strong></button><button className="panel impact-kpi" type="button" onClick={() => pick({ title: 'Service Hours', services })}><span>Service Hours</span><strong>{number(services.reduce((sum, row) => sum + row.minutes, 0) / 60)}</strong></button><button className="panel impact-kpi" type="button" onClick={() => pick({ title: 'Calls', calls })}><span>Calls</span><strong>{number(calls.length)}</strong></button></div>
      <section className="impact-summary-card"><header className="impact-summary-heading"><h3>Division Summary</h3><div className="impact-summary-tabs" role="group" aria-label="Division Summary metric" data-export-hide>{(['clients', 'services', 'hours', 'calls'] as const).map((entry) => <button type="button" key={entry} className={kind === entry ? 'active' : ''} aria-pressed={kind === entry} onClick={() => setComparison(entry)}>{entry === 'clients' ? 'Clients' : entry === 'services' ? 'Service Counts' : entry === 'hours' ? 'Service Hours' : 'Calls'}</button>)}</div></header><ImpactBars limit={Infinity} title={kind === 'clients' ? 'Clients Served by Program' : kind === 'services' ? 'Service Counts by Program' : kind === 'hours' ? 'Service Hours by Program' : 'Calls by Program'} items={rows.map((row) => ({ label: row.program, value: kind === 'clients' ? row.clientsServed : kind === 'services' ? row.services.length : kind === 'hours' ? row.serviceHours : row.callCount, color: row.program === 'REACH Center' ? '#008c99' : '#7d256e' }))} onPick={(program) => { const row = rows.find((entry) => entry.program === program); if (row) pick({ title: program, ...(kind === 'clients' ? { clients: row.clients } : kind === 'calls' ? { calls: row.calls } : { services: row.services }) }) }} /><p className="impact-report-context">Clients count once division-wide and may appear in several programs.</p></section>
      <div className="impact-charts">
        <ImpactPie title="Age" slices={groups(ages, (label) => clients.filter((client) => programImpactAge(client.dob, asOf) === label))} total={clients.length} valueLabel={number} totalLabel="clients" onPick={(label) => pick({ title: label, clients: clients.filter((client) => programImpactAge(client.dob, asOf) === label) })} />
        <ImpactPie title="Gender" slices={groups([...new Set(clients.map(gender))], (label) => clients.filter((client) => gender(client) === label))} total={clients.length} valueLabel={number} totalLabel="clients" onPick={(label) => pick({ title: label, clients: clients.filter((client) => gender(client) === label) })} />
        <ImpactPie title="Client Special Classification" slices={groups([...new Set(clients.flatMap(classifications))], (label) => clients.filter((client) => classifications(client).includes(label)))} total={clients.reduce((sum, client) => sum + classifications(client).length, 0)} valueLabel={number} totalLabel="selections" onPick={(label) => pick({ title: label, clients: clients.filter((client) => classifications(client).includes(label)) })} />
        {(['category', 'service'] as const).map((field) => <ImpactBars key={field} title={field === 'category' ? 'Services by Service Category' : 'Services by Service'} items={breakdown(field)} onPick={(label) => pick({ title: label === '__all__' ? 'All services' : label, services: label === '__all__' ? services : services.filter((row) => row[field] === label) })} />)}
        <ImpactBars title="Call Outcomes" items={outcomes} onPick={(label) => pick({ title: label === '__all__' ? 'All call outcomes' : label, calls: label === '__all__' ? calls : calls.filter((row) => (row.outcomes?.length ? row.outcomes : ['Not recorded']).includes(label)) })} />
        <section className="impact-chart-card impact-wide-chart"><h3>New and Continuing Clients by Program</h3>{cohorts.map((row) => <div key={row.program} className="impact-cohort-row"><strong>{row.program}</strong><div className="impact-cohort-stack">{row.groups.map((group, index) => <button type="button" key={group.label} style={{ flex: Math.max(group.clients.length, .2), background: COLORS[index % COLORS.length] }} aria-label={`${row.program}: ${group.label}, ${group.clients.length} clients. View records`} onClick={() => pick({ title: `${row.program}: ${group.label}`, clients: group.clients })}>{group.clients.length}</button>)}</div><div className="impact-cohort-legend">{row.groups.map((group, index) => <button type="button" key={group.label} onClick={() => pick({ title: `${row.program}: ${group.label}`, clients: group.clients })}><span style={{ background: COLORS[index % COLORS.length] }} />{group.label}: {group.clients.length}</button>)}</div></div>)}</section>
      </div>
      <details className="impact-metric-guide"><summary>Metric definitions</summary><p className="impact-data-note">Distinct clients with services in the selected period; clients may appear in multiple program bars but count once division-wide. Age as of {asOf}. Special classifications and call outcomes can have multiple selections. Continuing clients have an enrollment spanning October 1 or were already served this fiscal year before this period. New This Period clients have earlier division service history; New To Division clients have none before this period. REACH calls include PHONE service contacts by client/date/time and Helpline records during October 1, 2026–September 30, 2027. {calls.filter((row) => row.missingTime).length} PHONE contacts have missing times and are grouped once per client/date for review.</p></details>
    </> : null}
    {ready && detail?.key === key ? <ProgramImpactDetail reportLabel="Division Impact" selection={detail.selection} onClose={closeDetail} {...actions} /> : null}
  </section>
}
