import { useEffect, useMemo, useState } from 'react'
import type { ImpactPeriod } from './impactMath'
import { loadServiceDrilldown } from './serviceDrilldown'
import { groupServiceDrilldown, scopeServiceDrilldown, type ServiceDrilldownRow } from './serviceDrilldownModel'

type Props = {
  staffName: string; canViewTeam: boolean; authorizedPrograms: string[]; period: ImpactPeriod
  programsLoading: boolean; programsError: string
}
const hours = (value: number) => value.toLocaleString(undefined, { maximumFractionDigits: 2 })
function formatDate(value: string) {
  if (!value) return ''
  const [year, month, day] = value.split('-').map(Number)
  return new Date(year, month - 1, day).toLocaleDateString()
}
const columns = ['Staff', 'Client Id', 'Client Name', 'Program Name', 'Program Start Date', 'Program End Date', 'Date of Service', 'Service Category', 'Service', 'Service Detail', 'Funder', 'Service Hours', 'Service Notes']

export default function ServiceDrilldownPanel({ staffName, canViewTeam, authorizedPrograms, period, programsLoading, programsError }: Props) {
  const [expanded, setExpanded] = useState(false)
  const [selectedProgram, setSelectedProgram] = useState('all')
  const [result, setResult] = useState<{ key: string; rows: ServiceDrilldownRow[] } | null>(null)
  const [error, setError] = useState<{ key: string; message: string } | null>(null)
  const scopeKey = [...new Set(authorizedPrograms)].sort().join('|')
  const requestKey = JSON.stringify([staffName, canViewTeam, scopeKey, period])
  const accessReady = !programsLoading && !programsError && !!scopeKey
  useEffect(() => {
    if (!expanded || !accessReady) return
    const controller = new AbortController()
    setResult(null); setError(null)
    void loadServiceDrilldown({ staffName, canViewTeam, programs: scopeKey.split('|') }, period, controller.signal).then((rows) => {
      if (!controller.signal.aborted) setResult({ key: requestKey, rows })
    }).catch((reason) => {
      if (!controller.signal.aborted) setError({ key: requestKey, message: String((reason as Error)?.message || reason) })
    })
    return () => controller.abort()
  }, [expanded, accessReady, staffName, canViewTeam, scopeKey, period, requestKey])
  const programs = useMemo(() => scopeKey ? scopeKey.split('|') : [], [scopeKey])
  const effectiveProgram = programs.includes(selectedProgram) ? selectedProgram : 'all'
  const rows = useMemo(() => result?.key === requestKey && accessReady ? scopeServiceDrilldown(result.rows, { staffName, canViewTeam, programs }, effectiveProgram) : [], [result, requestKey, accessReady, staffName, canViewTeam, programs, effectiveProgram])
  const groups = useMemo(() => groupServiceDrilldown(rows), [rows])
  const loaded = accessReady && result?.key === requestKey
  const failure = error?.key === requestKey ? error.message : ''
  return <details className="impact-roster panel impact-service-drilldown" onToggle={(event) => setExpanded(event.currentTarget.open)}>
    <summary>Service Drilldown</summary>
    <div className="impact-roster-content">
      <div className="impact-roster-toolbar">
        <p className="hint">{canViewTeam ? 'Service activity for staff in your authorized programs.' : 'Service records created by you in your authorized programs.'} Uses the reporting period selected above. Expand staff, then a service category to see records.</p>
        <label className="impact-roster-program-filter"><span>Program</span><select value={effectiveProgram} onChange={(event) => setSelectedProgram(event.target.value)} disabled={!programs.length || !accessReady}><option value="all">All programs available to your role</option>{programs.map((program) => <option key={program} value={program}>{program}</option>)}</select></label>
      </div>
      {programsLoading ? <p className="hint" role="status">Loading your program access…</p> : programsError ? <p className="error" role="alert">Program access could not be loaded. {programsError}</p> : !scopeKey ? <p className="hint">No program access is assigned to your current role.</p> : null}
      {expanded && accessReady && !loaded && !failure ? <p className="hint" role="status">Loading Service Drilldown…</p> : null}
      {accessReady && failure ? <p className="error" role="alert">Service Drilldown could not be loaded. {failure}</p> : null}
      {loaded ? <>
        <p className="impact-service-totals" role="status">{rows.length.toLocaleString()} services · {hours(groups.reduce((sum, group) => sum + group.hours, 0))} total service hours</p>
        {!rows.length ? <p className="hint">No services for this reporting period and program selection.</p> : null}
        <div key={`${requestKey}|${effectiveProgram}`} className="impact-service-groups">{groups.map((group) => <details key={group.key} className="impact-service-staff">
          <summary><strong>{group.staff}</strong><span>{group.count.toLocaleString()} services · {hours(group.hours)} hours</span></summary>
          <div className="impact-service-categories">{group.categories.map((category) => <details key={category.category} className="impact-service-category">
            <summary><strong>{category.category}</strong><span>{category.count.toLocaleString()} services · {hours(category.hours)} hours</span></summary>
            <div className="impact-roster-table-wrap" role="region" aria-label={`${group.staff}: ${category.category} services`} tabIndex={0}>
              <table className="impact-roster-table impact-service-table"><thead><tr>{columns.map((column) => <th scope="col" key={column}>{column}</th>)}</tr></thead>
                <tbody>{category.rows.map((row) => <tr key={row.id}>
                  <td>{row.staff}</td><td>{row.clientRecordId}</td><td>{row.clientName}</td><td>{row.program}</td><td>{formatDate(row.programStartDate)}</td><td>{formatDate(row.programEndDate)}</td><td>{formatDate(row.date)}</td><td>{row.category}</td><td>{row.service}</td><td>{row.serviceDetail}</td><td>{row.funder}</td><td>{hours(row.minutes / 60)}</td><td className="impact-service-notes">{row.notes}</td>
                </tr>)}</tbody>
              </table>
            </div>
          </details>)}</div>
        </details>)}</div>
      </> : null}
    </div>
  </details>
}
