import { useEffect, useMemo, useState } from 'react'
import { defaultServiceDrilldownDates } from './serviceDrilldownDates'
import ServiceDrilldownDateFilter from './ServiceDrilldownDateFilter'
import { loadServiceDrilldown } from './serviceDrilldown'
import { groupServiceDrilldown, scopeServiceDrilldown, summarizeServiceDrilldown, type ServiceDrilldownRow } from './serviceDrilldownModel'
import ImpactStaffFilter from './ImpactStaffFilter'
import { exportServiceWorkbook } from './impactWorkbook'
import SortableRecordTable from './SortableRecordTable'
import ServiceDrilldownTable, { type ServiceDrilldownRecordActions } from './ServiceDrilldownTable'

type Props = ServiceDrilldownRecordActions & {
  allowedStaff?: string[]; staffName: string; canViewTeam: boolean; authorizedPrograms: string[]
  programsLoading: boolean; programsError: string
}
const hours = (value: number) => value.toLocaleString(undefined, { maximumFractionDigits: 2 })
export default function ServiceDrilldownPanel({ allowedStaff, staffName, canViewTeam, authorizedPrograms, programsLoading, programsError, onOpenClient, onOpenProgramEnrollment, onOpenService }: Props) {
  const [selectedStaff, setSelectedStaff] = useState<string[] | null>(null)
  const [exportError, setExportError] = useState('')
  const staffKey = JSON.stringify(allowedStaff)
  const [expanded, setExpanded] = useState(true)
  const [selectedProgram, setSelectedProgram] = useState('all')
  const [dateRange, setDateRange] = useState(defaultServiceDrilldownDates)
  const { startDate, endDate } = dateRange
  const [result, setResult] = useState<{ key: string; rows: ServiceDrilldownRow[] } | null>(null)
  const [error, setError] = useState<{ key: string; message: string } | null>(null)
  const scopeKey = [...new Set(authorizedPrograms)].sort().join('|')
  const requestKey = JSON.stringify([staffName, canViewTeam, scopeKey, startDate, endDate, staffKey])
  const accessReady = !programsLoading && !programsError && !!scopeKey
  useEffect(() => {
    if (!expanded || !accessReady) return
    const controller = new AbortController()
    setResult(null); setError(null)
    void loadServiceDrilldown({ staffName, canViewTeam, allowedStaff, programs: scopeKey.split('|') }, { startDate, endDate }, controller.signal).then((rows) => {
      if (!controller.signal.aborted) setResult({ key: requestKey, rows })
    }).catch((reason) => {
      if (!controller.signal.aborted) setError({ key: requestKey, message: String((reason as Error)?.message || reason) })
    })
    return () => controller.abort()
  }, [expanded, accessReady, staffName, canViewTeam, scopeKey, startDate, endDate, requestKey, staffKey, allowedStaff])
  const programs = useMemo(() => scopeKey ? scopeKey.split('|') : [], [scopeKey])
  const effectiveProgram = programs.includes(selectedProgram) ? selectedProgram : 'all'
  const programRows = useMemo(() => result?.key === requestKey && accessReady ? scopeServiceDrilldown(result.rows, { staffName, canViewTeam, allowedStaff, programs }, effectiveProgram) : [], [result, requestKey, accessReady, staffName, canViewTeam, programs, effectiveProgram, allowedStaff])
  const staffOptions = [...new Set(programRows.map((row) => row.staff))].sort()
  const rows = programRows.filter((row) => selectedStaff === null || selectedStaff.includes(row.staff))
  const groups = useMemo(() => groupServiceDrilldown(rows), [rows])
  const summary = useMemo(() => summarizeServiceDrilldown(rows), [rows])
  const loaded = accessReady && result?.key === requestKey
  const failure = error?.key === requestKey ? error.message : ''
  return <details open className="impact-roster panel impact-service-drilldown" onToggle={(event) => setExpanded(event.currentTarget.open)}>
    <summary>Service Drilldown</summary>
    <div className="impact-roster-content">
      <div className="impact-roster-toolbar">
        <p className="hint">{canViewTeam ? 'Service activity for staff in your authorized programs.' : 'Service records created by you in your authorized programs.'} Expand staff, then a service category to see records.</p>
        <label className="impact-roster-program-filter"><span>Program</span><select value={effectiveProgram} onChange={(event) => { setSelectedProgram(event.target.value); setSelectedStaff(null) }} disabled={!programs.length || !accessReady}><option value="all">All programs available to your role</option>{programs.map((program) => <option key={program} value={program}>{program}</option>)}</select></label>
      </div>
      {canViewTeam ? <ImpactStaffFilter options={staffOptions} selected={selectedStaff} onChange={setSelectedStaff} /> : null}
      <button type="button" className="secondary" disabled={!loaded} onClick={() => { setExportError(''); void exportServiceWorkbook(rows).catch((reason) => setExportError(String(reason))) }}>Export Excel</button>
      {exportError ? <p role="alert" className="error">{exportError}</p> : null}
      <ServiceDrilldownDateFilter value={dateRange} onApply={setDateRange} disabled={!accessReady} />
      <p className="hint">Reporting dates: <time dateTime={startDate}>{startDate}</time> through <time dateTime={endDate}>{endDate}</time> (inclusive).</p>
      {programsLoading ? <p className="hint" role="status">Loading your program access…</p> : programsError ? <p className="error" role="alert">Program access could not be loaded. {programsError}</p> : !scopeKey ? <p className="hint">No program access is assigned to your current role.</p> : null}
      {expanded && accessReady && !loaded && !failure ? <p className="hint" role="status">Loading Service Drilldown…</p> : null}
      {accessReady && failure ? <p className="error" role="alert">Service Drilldown could not be loaded. {failure}</p> : null}
      {loaded ? <>
        <section className="impact-service-summary" aria-label="Service Drilldown summary">
          <h3>Service Summary</h3>
          <p className="impact-service-totals" role="status">{summary.count.toLocaleString()} services · {hours(summary.hours)} total service hours · {summary.clients.toLocaleString()} distinct clients served</p>
          {rows.length ? <div className="impact-roster-table-wrap"><SortableRecordTable className="impact-roster-table impact-service-summary-table">
            <thead><tr><th>Service Category</th><th>Service Count</th><th>Service Hours</th><th>Number of Clients Served</th></tr></thead>
            <tbody>{summary.categories.map((category) => <tr key={category.category}><td>{category.category}</td><td data-sort-value={category.count}>{category.count.toLocaleString()}</td><td data-sort-value={category.hours}>{hours(category.hours)}</td><td data-sort-value={category.clients}>{category.clients.toLocaleString()}</td></tr>)}</tbody>
          </SortableRecordTable></div> : null}
          <p className="hint">Clients are counted once in each group using their client ID. A client in multiple categories or staff groups is counted once in the overall total.</p>
        </section>
        {!rows.length ? <p className="hint">No services for this date range and program selection.</p> : null}
        <div key={`${requestKey}|${effectiveProgram}`} className="impact-service-groups">{groups.map((group) => <details key={group.key} className="impact-service-staff">
          <summary><strong>{group.staff}</strong><span>{group.count.toLocaleString()} services · {hours(group.hours)} hours · {group.clients.toLocaleString()} distinct clients served</span></summary>
          <div className="impact-service-categories">{group.categories.map((category) => <details key={category.category} className="impact-service-category">
            <summary><strong>{category.category}</strong><span>{category.count.toLocaleString()} services · {hours(category.hours)} hours · {category.clients.toLocaleString()} distinct clients served</span></summary>
            <ServiceDrilldownTable rows={category.rows} label={`${group.staff}: ${category.category} services`} onOpenClient={onOpenClient} onOpenProgramEnrollment={onOpenProgramEnrollment} onOpenService={onOpenService} />
          </details>)}</div>
        </details>)}</div>
      </> : null}
    </div>
  </details>
}
