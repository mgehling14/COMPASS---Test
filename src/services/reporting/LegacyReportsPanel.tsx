import { downloadReportRows, reportFilename } from './downloadReportRows'
import { reportDatasetLabel } from './reportLabels'
import { useEffect, useMemo, useRef, useState } from 'react'
import catalogData from './legacyReportCatalog.json'
import { DEFAULT_REPORT_MAPPINGS, legacyLabel, type ReportMappings } from './reportMappings'
import { readReportSchema, type ReportSchema } from './reportDataverse'
import { planLegacyReport } from './reportPlan'
import { isAnnualDemographics } from './annualDemographics'
import { usesDesExhibitEDqCalendar, usesOvwFiscalCalendar } from './ovwFiscalCalendar'
import { runLegacyReport } from './runLegacyReport'
import LegacyReportView from './LegacyReportView'
import SaspMuskieReportView from './SaspMuskieReportView'
import { SASP_MUSKIE_REPORT, isSaspMuskieReport, planSaspMuskieReport } from './saspMuskiePlan'
import { runSaspMuskieReport } from './saspMuskieReport'
import GlendaleReportView from './GlendaleReportView'
import { GLENDALE_REPORT, isGlendaleReport, planGlendaleReport } from './glendalePlan'
import { runGlendaleReport } from './glendaleReport'
import DesBosReportView from './DesBosReportView'
import { DES_BOS_REPORTS, isDesBosReport, planDesBosReport } from './desBosPlan'
import { runDesBosReport } from './desBosReport'
import { reportCsv } from '../desDvReport'
import { DEFAULT_NATIVE_DES_DV_OPTIONS, isNativeDesDvReport, prepareNativeDesDvReport, type NativeDesDvOptions } from './nativeDesDvPlan'
import type { LegacyReport, LegacyReportResult, ReportCatalog } from './reportTypes'
import { prepareQuarterlyReport, quarterlyFamily, quarterlyPeriod } from './quarterlyPlan'
import { runQuarterlyReport } from './quarterlyReport'
import QuarterlyReportView from './QuarterlyReportView'
import type { QuarterlyFamily, QuarterlyPeriod, QuarterlyReportResult } from './quarterlyTypes'
import ReportRecordDialog, { type ReportRecordAccess } from './ReportRecordDialog'
import type ReportPdfPreview from './ReportPdfPreview'
import './LegacyReports.css'
import './ReportingWorkspace.css'

const catalog: ReportCatalog = { ...(catalogData as unknown as ReportCatalog), reports: [...(catalogData as unknown as ReportCatalog).reports, SASP_MUSKIE_REPORT, GLENDALE_REPORT, ...DES_BOS_REPORTS] }
const quarterlyReports = catalog.reports.filter(entry => quarterlyFamily(entry) && entry.id !== 'voca-quarterly-service-data-v26-0')
const convertedDq = new Set(['des-sv-client-dq-v24-1', 'des-sv-client-services-dq-v24-1', 'des-sv-helpline-call-dq-v24-0', 'des-dv-client-dq-exhibit-f-v25-0', 'des-dv-client-services-dq-exhibit-f-v25-0', 'sage-client-dq-report-v25-0', 'sage-client-services-dq-report-v25-0', 'voca-client-demographics-dq-report-v25-0', 'voca-client-services-dq-report-v25-0', 'voca-quarterly-service-data-v26-0'])
const companionIds: Record<string, string[]> = {
  'des-dv-monthly-report-exhibit-e-v26-0': ['des-dv-client-dq-exhibit-e-v25-0', 'des-dv-client-exits-dq-exhibit-e-v25-0', 'des-dv-bednight-dq-v26-0'],
  'ovw-monthly-report-exhibit-j-v26-1': ['ovw-dq-report-v26-1'],
}
const monthlyChecks = new Set(Object.values(companionIds).flat())
const otherReports = catalog.reports.filter(entry => !quarterlyFamily(entry) && !convertedDq.has(entry.id) && !monthlyChecks.has(entry.id))
const familyDisplay: Record<QuarterlyFamily, { label: string; caption: string; title: string; description: string }> = {
  'des-dv': {
    label: 'DES DV · Exhibit F', caption: 'Domestic violence · All funders',
    title: 'DES DV Quarterly Report', description: 'Exhibit F covers domestic violence clients and services across all funders.',
  },
  'des-sv': {
    label: 'DES SV · Exhibit C', caption: 'REACH Center · All funders',
    title: 'DES SV Quarterly Report', description: 'Exhibit C covers REACH Center clients and services across all funders.',
  },
  sage: {
    label: 'DV & SV SAGE', caption: 'VOCA-funded activity',
    title: 'DV and SV SAGE Report', description: 'Clients requesting and receiving VOCA-funded services and their service outcomes.',
  },
  voca: {
    label: 'VOCA Quarterly', caption: 'Clients and direct services',
    title: 'VOCA Quarterly Report', description: 'Client demographics and direct services in one report.',
  },
  'program-metrics': {
    label: 'Program Metrics', caption: 'Program activity · July fiscal year',
    title: 'Program Metrics', description: 'Quarterly and fiscal year-to-date activity across your selected programs.',
  },
}
const periodDate = new Intl.DateTimeFormat('en-US', { month: '2-digit', day: '2-digit', year: 'numeric', timeZone: 'UTC' })
function quarterlyDefaults(family: QuarterlyFamily): Record<string, unknown> {
  const now = new Date(), startMonth = family === 'program-metrics' ? 6 : 9
  return { Fiscal_Year: now.getFullYear() + Number(now.getMonth() >= startMonth), Quarter: `Q${Math.floor((now.getMonth() - startMonth + 12) % 12 / 3) + 1}`, Program_Name: ['DVSTOP'] }
}
function defaults(): Record<string, unknown> {
  const now = new Date(), first = new Date(now.getFullYear(), now.getMonth() - 1, 1), last = new Date(now.getFullYear(), now.getMonth(), 0)
  const day = (value: Date) => `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`
  return { ReportPeriodStart: day(first), ReportPeriodEnd: day(last), ReportMonth: day(first).slice(0, 7), Fiscal_Year: now.getFullYear(), fiscal_year: now.getFullYear(), Quarter: 'Q1', Program_Name: 'DVSTOP' }
}
function download(content: string, name: string, type = 'text/csv;charset=utf-8') { const url = URL.createObjectURL(new Blob([content], { type })), link = document.createElement('a'); link.href = url; link.download = name; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000) }
const reportPreferences = new Map<string, Record<string, unknown>>()
const recentReportIds: string[] = []
const shortReportTitle = (title: string) => title.replace(/\s*\(v[\d.]+\)$/, '').replace('Quarterly Report', 'Quarterly').replace('Monthly Report', 'Monthly')
export default function LegacyReportsPanel({ canView, canManage, recordAccess }: { canView: boolean; canManage: boolean; recordAccess?: (source: string) => ReportRecordAccess | undefined }) {
  const [selected, setSelected] = useState('')
  const [reportSearch, setReportSearch] = useState('')
  const [recent, setRecent] = useState(() => [...recentReportIds])
  const [companion, setCompanion] = useState<{ id: string; parentResult: LegacyReportResult; parentProgress: string; parentExpanded: boolean } | null>(null)
  const activeId = companion?.id ?? selected
  const [recordTarget, setRecordTarget] = useState<{ source: string; id: string } | null>(null)
  const onOpenRecord = (source: string, id: string) => setRecordTarget({ source, id })
  const workspace = useRef<HTMLElement>(null)
  const printRequest = useRef(0)
  const [printPreview, setPrintPreview] = useState<{ View?: typeof ReportPdfPreview; blob: Blob | null; error: string; filename: string } | null>(null)
  const [parameters, setParameters] = useState<Record<string, unknown>>(() => ({ ...defaults(), ...quarterlyDefaults('des-dv') })), [mappings, setMappings] = useState<ReportMappings>(() => structuredClone(DEFAULT_REPORT_MAPPINGS))
  const [result, setResult] = useState<LegacyReportResult | null>(null), [busy, setBusy] = useState(false), [progress, setProgress] = useState(''), [error, setError] = useState('')
  const [mappingTable, setMappingTable] = useState('ProgramEnrollment'), [schema, setSchema] = useState<ReportSchema | null>(null), [schemaBusy, setSchemaBusy] = useState(false)
  const [expandDetails, setExpandDetails] = useState(false)
  const [progressPercent, setProgressPercent] = useState<number | undefined>(undefined)
  const [nativeOptions, setNativeOptions] = useState<NativeDesDvOptions>(() => structuredClone(DEFAULT_NATIVE_DES_DV_OPTIONS))
  const request = useRef<AbortController | null>(null), schemaRequest = useRef<AbortController | null>(null)
  const report = useMemo(() => prepareQuarterlyReport(prepareNativeDesDvReport((catalog.reports.find((entry) => entry.id === activeId) ?? quarterlyReports[0] ?? catalog.reports[0]))), [activeId]), plan = useMemo(() => isSaspMuskieReport(report) ? planSaspMuskieReport() : isGlendaleReport(report) ? planGlendaleReport() : isDesBosReport(report) ? planDesBosReport(report) : planLegacyReport(report, catalog), [report])
  const quarterly = quarterlyFamily(report)
  let selectedPeriod: QuarterlyPeriod | null = null, periodError = ''
  if (quarterly) { try { selectedPeriod = quarterlyPeriod(quarterly, parameters.Fiscal_Year, parameters.Quarter) } catch (failure) { periodError = String((failure as Error).message) } }
  const sasp = isSaspMuskieReport(report)
  const glendale = isGlendaleReport(report)
  const desBos = isDesBosReport(report)
  const native = isNativeDesDvReport(report)
  const ovwCalendar = usesOvwFiscalCalendar(report)
  const choices = [...quarterlyReports, ...otherReports].sort((a, b) => a.title.localeCompare(b.title))
  const currentFiscalYear = new Date().getFullYear() + 1
  const fiscalYears = Array.from(new Set([Number(parameters.Fiscal_Year), Number(parameters.fiscal_year), ...(result?.datasets.filter_fiscal_year?.rows || []).map(row => Number(row.fiscal_year)), ...Array.from({ length: 13 }, (_, index) => currentFiscalYear + 1 - index)])).filter(Number.isInteger).sort((a, b) => b - a)
  const selectedPrograms: string[] = Array.isArray(parameters.Program_Name) ? parameters.Program_Name : []
  function choosePrograms(programs: string[]) { setParameters(current => ({ ...current, Program_Name: programs })); clear() }
  const selectionDisabled = busy || schemaBusy
  const fieldErrors: Record<string, string> = {}
  if (selected) for (const field of report.parameters) {
    if (parameters[field.name] === '' || parameters[field.name] === undefined) fieldErrors[field.name] = 'Choose ' + (field.prompt || field.name).toLowerCase() + '.'
  }
  if (!quarterly && parameters.ReportPeriodStart && parameters.ReportPeriodEnd && String(parameters.ReportPeriodEnd) < String(parameters.ReportPeriodStart)) fieldErrors.ReportPeriodEnd = 'End date must be on or after start date.'
  const exportPeriod = quarterly && selectedPeriod ? selectedPeriod.start + ' to ' + selectedPeriod.end : report.parameters.some(field => field.type === 'Month') ? String(parameters.ReportMonth || '') : report.parameters.some(field => field.name === 'fiscal_year') ? 'FY' + String(parameters.fiscal_year) : String(parameters.ReportPeriodStart || '') + ' to ' + String(parameters.ReportPeriodEnd || '')
  useEffect(() => { if (selected) reportPreferences.set(selected, structuredClone(parameters)) }, [selected, parameters])
  useEffect(() => () => { request.current?.abort(); schemaRequest.current?.abort(); printRequest.current++ }, [])
  useEffect(() => { if (!canView) { request.current?.abort(); schemaRequest.current?.abort(); setResult(null); setCompanion(null); setRecordTarget(null); closePrintPreview() } }, [canView])
  useEffect(() => { if (!canManage) { schemaRequest.current?.abort(); setSchema(null); setMappings(structuredClone(DEFAULT_REPORT_MAPPINGS)); setNativeOptions(structuredClone(DEFAULT_NATIVE_DES_DV_OPTIONS)) } }, [canManage])
  function closePrintPreview() {
    printRequest.current++
    setPrintPreview(null)
  }
  async function previewReport() {
    if (!result || !workspace.current) return
    const token = ++printRequest.current
    const filename = reportFilename(shortReportTitle(report.title), exportPeriod, '') + '.pdf'
    setPrintPreview({ blob: null, error: '', filename })
    try {
      const { default: View } = await import('./ReportPdfPreview')
      if (token !== printRequest.current) return
      setPrintPreview({ View, blob: null, error: '', filename })
      const [{ buildReportPrintContent }, { generateReportPdf }] = await Promise.all([import('./reportPrintContent'), import('./reportPdf')])
      if (token !== printRequest.current || !workspace.current) return
      const content = buildReportPrintContent(report, result, parameters, workspace.current)
      const blob = await generateReportPdf(content)
      if (token === printRequest.current) setPrintPreview({ View, blob, error: '', filename })
    } catch {
      if (token === printRequest.current) setPrintPreview(current => current && { ...current, error: 'Compass could not prepare the PDF. Close the preview and try again.' })
    }
  }
  function clear() { closePrintPreview(); setCompanion(null); setResult(null); setError(''); setProgress(''); setProgressPercent(undefined) }
  function chooseReport(id: string) {
    if (selected) reportPreferences.set(selected, structuredClone(parameters))
    const family = quarterlyFamily({ id })
    setSelected(id)
    setParameters(reportPreferences.get(id) || { ...defaults(), ...(family ? quarterlyDefaults(family) : {}) })
    if (id) {
      const next = [id, ...recent.filter(value => value !== id)].slice(0, 4)
      recentReportIds.splice(0, recentReportIds.length, ...next)
      setRecent(next)
    }
    clear()
  }
  function previousPeriod() {
    if (quarterly) {
      const quarter = Number(String(parameters.Quarter).replace('Q', ''))
      setParameters(current => ({ ...current, Quarter: 'Q' + (quarter === 1 ? 4 : quarter - 1), Fiscal_Year: Number(current.Fiscal_Year) - Number(quarter === 1) }))
    } else if (report.parameters.some(field => field.type === 'Month')) {
      const date = new Date(String(parameters.ReportMonth) + '-01T12:00:00')
      date.setMonth(date.getMonth() - 1)
      setParameters(current => ({ ...current, ReportMonth: date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') }))
    } else if (report.parameters.some(field => field.name === 'fiscal_year')) {
      setParameters(current => ({ ...current, fiscal_year: Number(current.fiscal_year) - 1 }))
    } else {
      const start = new Date(String(parameters.ReportPeriodStart) + 'T12:00:00')
      const first = new Date(start.getFullYear(), start.getMonth() - 1, 1), last = new Date(start.getFullYear(), start.getMonth(), 0)
      const day = (date: Date) => date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date.getDate()).padStart(2, '0')
      setParameters(current => ({ ...current, ReportPeriodStart: day(first), ReportPeriodEnd: day(last) }))
    }
    clear()
  }
  function changeField(field: string, value: string) { if (!canManage) return; setMappings((current) => ({ ...current, [mappingTable]: { ...current[mappingTable], fields: { ...current[mappingTable].fields, [field]: value } } })); clear() }
  async function inspectSchema() {
    if (!canView || !canManage || schemaBusy || busy) return
    const controller = new AbortController(); schemaRequest.current = controller; setSchemaBusy(true); setSchema(null); setError('')
    try { const current = await readReportSchema(mappings[mappingTable].alias, controller.signal); controller.signal.throwIfAborted(); setSchema(current) } catch (failure) { if (!controller.signal.aborted) setError(String((failure as Error)?.message || failure)) } finally { if (schemaRequest.current === controller) { schemaRequest.current = null; setSchemaBusy(false) } }
  }
  function openCompanion(check: LegacyReport) {
    if (!canView || selectionDisabled || !result || companion || !companionIds[selected]?.includes(check.id)) return
    closePrintPreview()
    setCompanion({ id: check.id, parentResult: result, parentProgress: progress, parentExpanded: expandDetails })
    setExpandDetails(false)
    setResult(null)
    void run(prepareNativeDesDvReport(check))
  }
  function backToReport() {
    if (!companion || selectionDisabled) return
    closePrintPreview()
    setResult(companion.parentResult)
    setProgress(companion.parentProgress)
    setExpandDetails(companion.parentExpanded)
    setError('')
    setCompanion(null)
  }
  async function run(target = report) {
    if (!canView || busy || schemaBusy) return
    if (Object.keys(fieldErrors).length) { setError('Review the highlighted report options.'); return }
    if (quarterly && periodError) { setError(periodError); return }
    if (!quarterly && parameters.ReportPeriodStart && parameters.ReportPeriodEnd && String(parameters.ReportPeriodStart) > String(parameters.ReportPeriodEnd)) { setError('Report end must be on or after start.'); return }
    for (const field of target.parameters) if (parameters[field.name] === '' || parameters[field.name] === undefined) { setError(`${field.prompt} is required.`); return }
    const startedAt = Date.now()
    const controller = new AbortController(); request.current = controller; setBusy(true); setError(''); setProgress('Preparing report'); setProgressPercent(undefined)
    const onProgress = (message: string, percent?: number) => { setProgress(message); if (percent !== undefined) setProgressPercent(value => Math.max(value ?? 0, Math.min(99, percent))) }
    try {
      const current = quarterly ? await runQuarterlyReport(report, parameters, canManage ? mappings : DEFAULT_REPORT_MAPPINGS, controller.signal, onProgress) : sasp
        ? await runSaspMuskieReport(parameters, canManage ? mappings : DEFAULT_REPORT_MAPPINGS, controller.signal, onProgress)
        : glendale ? await runGlendaleReport(parameters, canManage ? mappings : DEFAULT_REPORT_MAPPINGS, controller.signal, onProgress)
        : desBos ? await runDesBosReport(report, parameters, canManage ? mappings : DEFAULT_REPORT_MAPPINGS, controller.signal, onProgress)
        : await runLegacyReport(target, catalog, parameters, canManage ? mappings : DEFAULT_REPORT_MAPPINGS, controller.signal, onProgress, canManage ? nativeOptions : DEFAULT_NATIVE_DES_DV_OPTIONS)
      controller.signal.throwIfAborted(); setResult(current)
      const missing = Object.values(current.datasets).filter(dataset => dataset.unavailable).length
      setProgress(`Report ready in ${((Date.now() - startedAt) / 1000).toFixed(1)} seconds.${missing ? ' Some sections need attention. Open data availability for details.' : ' Review data quality before submission.'}`)

    } catch (failure) { if (controller.signal.aborted) setProgress(result ? 'Update cancelled. Showing the previous completed report.' : 'Report cancelled.'); else setError(String((failure as Error)?.message || failure)) } finally { if (request.current === controller) { request.current = null; setBusy(false) } }
  }
  if (!canView) {
    return (
      <article className="reporting-workspace reporting-workspace-denied">
        <h2>Reporting</h2>
        <p className="hint">Reports require the Reporting or IT Admin role and are unavailable in View as User.</p>
      </article>
    )
  }

  const family = quarterly ? familyDisplay[quarterly] : null
  return (
    <article className="reporting-workspace" ref={workspace}>
      <nav className="reporting-navigation" aria-label="Report selection">
        <label className="reporting-report-search">Find a report<input type="search" value={reportSearch} placeholder="Search reports" disabled={selectionDisabled} onChange={event => setReportSearch(event.target.value)} /></label>
        <label className="reporting-report-selector">
          Report
          <select value={selected} disabled={selectionDisabled} onChange={event => chooseReport(event.target.value)}>
            <option value="">Select a report</option>
            {choices.filter(entry => entry.id === selected || entry.title.toLowerCase().includes(reportSearch.trim().toLowerCase())).map(entry => <option key={entry.id} value={entry.id}>{shortReportTitle(entry.title)}</option>)}
          </select>
        </label>
        {!!recent.length && <div className="reporting-recents"><span>Recent</span>{recent.map(id => { const entry = choices.find(item => item.id === id); return entry ? <button key={id} type="button" className="secondary" disabled={selectionDisabled} onClick={() => chooseReport(id)}>{shortReportTitle(entry.title)}</button> : null })}</div>}
      </nav>

      {selected ? <div className="reporting-content">
        {companion && <button type="button" className="secondary reporting-back" disabled={selectionDisabled} onClick={backToReport}>{`Back to ${catalog.reports.find(entry => entry.id === selected)?.title}`}</button>}
        <header className="reporting-heading">
          <h2>{family?.title ?? shortReportTitle(report.title)}</h2>
          {/\(v[\d.]+\)/.test(report.title) && <p className="reporting-version">Version {report.title.match(/\(v([\d.]+)\)/)?.[1]}</p>}
          {family ? <p>{family.description}</p> : null}
        </header>

        <div className="reporting-filter-bar">
          <fieldset disabled={selectionDisabled || !!companion} className="reporting-parameters" aria-label="Report parameters">
            {report.parameters.map(field => quarterly === 'program-metrics' && field.name === 'Program_Name' ? (
              <div className="reporting-program-picker" key={field.name}>
                <span id="reporting-program-label">Programs</span>
                <details onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false }}
                  onKeyDown={event => { if (event.key === 'Escape') { event.currentTarget.open = false; event.currentTarget.querySelector('summary')?.focus() } }}>
                  <summary aria-labelledby="reporting-program-label reporting-program-summary"><span id="reporting-program-summary">{
                    selectedPrograms.length === field.values.length ? 'All programs' : selectedPrograms.length > 1 ? `${selectedPrograms.length} programs selected` : selectedPrograms[0] || 'Select programs'
                  }</span></summary>
                  <div className="reporting-program-options">
                    <label><input type="checkbox" checked={selectedPrograms.length === field.values.length}
                      ref={input => { if (input) input.indeterminate = selectedPrograms.length > 0 && selectedPrograms.length < field.values.length }}
                      onChange={event => choosePrograms(event.target.checked ? field.values.map(option => option.value) : [])} />All programs</label>
                    {field.values.map(option => <label key={option.value}><input type="checkbox" checked={selectedPrograms.includes(option.value)}
                      onChange={event => choosePrograms(event.target.checked ? [...selectedPrograms, option.value] : selectedPrograms.filter(program => program !== option.value))} />{option.label}</label>)}
                  </div>
                </details>
              </div>
            ) : (
              <label key={field.name} className={fieldErrors[field.name] ? 'reporting-field-error' : undefined}>
                {field.prompt || field.name}
                {field.name.toLowerCase() === 'fiscal_year' ? (
                  <select aria-invalid={!!fieldErrors[field.name]} aria-describedby={fieldErrors[field.name] ? 'report-error-' + field.name : undefined} value={String(parameters[field.name] ?? '')} onChange={event => { setParameters(current => ({ ...current, [field.name]: Number(event.target.value) })); clear() }}>
                    {fiscalYears.map(year => <option key={year} value={year}>FY{year}</option>)}
                  </select>
                ) : field.values.length ? (
                  <select aria-invalid={!!fieldErrors[field.name]} aria-describedby={fieldErrors[field.name] ? 'report-error-' + field.name : undefined}
                    value={String(parameters[field.name] ?? '')}
                    onChange={event => { setParameters(current => ({ ...current, [field.name]: event.target.value })); clear() }}
                  >
                    {field.values.map(value => (
                      <option key={value.value} value={value.value}>
                        {legacyLabel(value.label || value.value).replaceAll('CAAFA Outreach', 'DV Outreach')}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input aria-invalid={!!fieldErrors[field.name]} aria-describedby={fieldErrors[field.name] ? 'report-error-' + field.name : undefined}
                    type={field.type === 'Month' ? 'month' : field.type === 'DateTime' ? 'date' : field.type === 'Integer' ? 'number' : 'text'}
                    value={String(parameters[field.name] ?? '')}
                    onChange={event => { setParameters(current => ({ ...current, [field.name]: field.type === 'Integer' ? Number(event.target.value) : event.target.value })); clear() }}
                  />
                )}
                {fieldErrors[field.name] && <span id={'report-error-' + field.name} className="error">{fieldErrors[field.name]}</span>}
              </label>
            ))}
          </fieldset>

          {quarterly ? (
            <div className="reporting-period">
              {selectedPeriod ? (
                <>
                  <strong>{periodDate.format(new Date(selectedPeriod.start))} – {periodDate.format(new Date(selectedPeriod.end))}</strong>
                  <span>{selectedPeriod.calendar}</span>
                </>
              ) : <span>{periodError}</span>}
            </div>
          ) : null}

          <div className="reporting-actions">
            <button type="button" className="primary" disabled={selectionDisabled || (quarterly === 'program-metrics' && !selectedPrograms.length)} onClick={() => void run()}>
              Run report
            </button>
            <button type="button" className="secondary" disabled={selectionDisabled || !!companion || !!periodError || !!Object.keys(fieldErrors).length} onClick={previousPeriod}>{quarterly ? 'Previous quarter' : report.parameters.some(field => field.name === 'fiscal_year') ? 'Previous fiscal year' : 'Previous month'}</button>
            {busy ? <button type="button" className="secondary" onClick={() => request.current?.abort()}>Cancel</button> : null}

          </div>
        </div>

        {busy ? <div className="reporting-progress" role="status">
          <div className="reporting-progress-label"><strong>{result ? 'Updating report' : 'Preparing your report'}</strong><span>{progress.startsWith('Calculat') ? 'Calculating totals' : progress.startsWith('Verif') ? 'Checking report sources' : 'Retrieving records'}</span></div>
          <progress max={100} value={progressPercent} aria-label="Report progress" />
        </div> : <p className="reporting-status" role="status">{progress}</p>}
        {error ? <p className="error" role="alert">{error}</p> : null}

        {result && !quarterly && <div className="reporting-result-actions legacy-report-actions">
          <button type="button" className="secondary" disabled={busy} onClick={previewReport}>Print report</button>
          <button type="button" className="secondary" disabled={busy} onClick={() => {
            const rows = Object.entries(result.datasets).flatMap(([name, dataset]) => (dataset.rows || []).map(row => ({ Section: reportDatasetLabel(name), ...row })))
            downloadReportRows(rows, reportFilename(shortReportTitle(report.title), exportPeriod, 'Report'), result.displayIds)
          }}>Export report CSV</button>
        </div>}
        {result && busy && <p className="hint">Showing the previous completed result while this report updates.</p>}
        {result && !companion && companionIds[selected] && (
          <section className="reporting-companions" aria-label="Data quality checks">
            <h3>Data quality checks</h3>
            <div className="legacy-report-actions">{catalog.reports.filter(entry => companionIds[selected].includes(entry.id)).map(check => (
              <button type="button" className="secondary" key={check.id} onClick={() => openCompanion(check)}>{check.title}</button>
            ))}</div>
          </section>
        )}
        {result && quarterly && 'quarterly' in result ? (
          <QuarterlyReportView onPrint={previewReport} onOpenRecord={onOpenRecord} key={`${selected}-${result.generatedAt}`} result={result as QuarterlyReportResult} />
        ) : result ? (
          <>
            <details key={result.generatedAt} className="legacy-report-validation reporting-source-details" open={Object.values(result.datasets).some(dataset => dataset.unavailable) || undefined}>
              <summary>Data availability &amp; downloads <span>{result.warnings.length ? ` · ${result.warnings.length} review notes` : ''}</span></summary>
              <p>Not validated against production or legacy report totals yet. Data changes during a run may require rerunning. Current app archive boundaries apply.</p>
              {!sasp && !glendale && !desBos ? (
                <label><input type="checkbox" checked={expandDetails} onChange={event => setExpandDetails(event.target.checked)} /> Expand all collapsible report details</label>
              ) : null}
              {result.warnings.map((warning, index) => <p key={index}>{warning}</p>)}
              {Object.entries(result.datasets).map(([name, dataset]) => (
                <div key={name}>
                  <strong>{reportDatasetLabel(name)} </strong>
                  {dataset.unavailable ? <span>{dataset.unavailable}</span> : (
                    <>
                      <span>{dataset.rows?.length.toLocaleString()} row(s)</span>{' '}
                      <button type="button" className="secondary" onClick={() => {
                        const rows = dataset.rows || []
                        const fields = [...new Set(rows.flatMap(Object.keys))].filter(field => field !== '__reportRowId')
                        const csv = reportCsv([fields, ...rows.map(row => fields.map(field => {
                          const value = row[field]
                          return typeof value === 'string' && result.displayIds[value] ? result.displayIds[value] : value === null || value === undefined ? '' : String(value)
                        }))])
                        download(csv, reportFilename(shortReportTitle(report.title), exportPeriod, reportDatasetLabel(name)) + '.csv')
                      }}>Download Full Dataset</button>
                    </>
                  )}
                </div>
              ))}
            </details>
            {sasp ? <SaspMuskieReportView onOpenRecord={onOpenRecord} result={result} parameters={parameters} expandDetails={expandDetails} />
              : glendale ? <GlendaleReportView onOpenRecord={onOpenRecord} result={result} parameters={parameters} />
                : desBos ? <DesBosReportView onOpenRecord={onOpenRecord} report={report} result={result} parameters={parameters} />
                  : <LegacyReportView onOpenRecord={onOpenRecord} report={report} parameters={parameters} result={result} expandDetails={expandDetails} />}
          </>
        ) : !busy && !error ? (
          <div className="reporting-empty"><p>Choose a period, then run the report to see the results.</p></div>
        ) : null}

        <details className="reporting-disclosure">
          <summary>Report inclusion</summary>
          <p className="hint">Archived records and clients marked as excluded from reports are omitted, along with their linked enrollments and records. IT Admin can update Report Inclusion on the Client Profile. Run the report again after changing inclusion.</p>
          {quarterly === 'program-metrics' ? <p className="hint">Program Metrics counts distinct clients separately for the quarter and the fiscal year to date. Use the report’s print and export actions to share the results.</p> : null}
          {quarterly === 'sage' || quarterly === 'voca' ? <p className="hint">VOCA funding only. Every client receiving a qualifying service also belongs to the requesting group. Counted-row downloads show how records contributed to the report.</p> : null}
          {quarterly === 'des-dv' || quarterly === 'des-sv' ? <p className="hint">DES quarterly reports include all funders and follow the October reporting year. Contributing records are available with the result.</p> : null}
        </details>

        {!quarterly ? (
          <details className="reporting-disclosure">
            <summary>Report notes</summary>
            {desBos ? (
              <p className="hint">DES BOS reports follow the supplied monthly Excel layouts for A New Leaf, CAAFA Shelter. Exhibit A summarizes shelter screenings marked not placed in shelter by turnaway reason. Exhibit D includes every CAAFA Shelter service recorded as Resource Navigation or with Referral/Resource in Service or Service Other. Internal Referral, External Referral, and Resources remain separate Type of Service values. Blank HMIS IDs or agencies remain visible, and exact duplicate source records are retained. Missing source fields remain blank rather than being inferred.</p>
            ) : glendale ? (
              <p className="hint">City of Glendale: Faith House Shelter, all funders. The July 1–June 30 reporting year uses DES first-count and DV Outreach transfer rules. Counts include each person and a separate household total with head-of-household demographics. Household results use an approved current-membership snapshot. HUD income and reimbursement amounts are not inferred. Each section has CSV and Word downloads.</p>
            ) : sasp ? (
              <p className="hint">SASP MUSKIE includes REACH Center enrollments with SASP-funded services. The report groups the original three sections and PDF-reference supplements under Monthly, then Annual, with separate CSV and Word downloads. Full datasets preserve selected-range totals for auditing. Calls count every qualifying Services record, regardless of meeting mode. All periods use the selected dates. Age uses the first qualifying service in each period. Original sections remain available when supplemental fields are missing. The completion checklist identifies manual items and unverified old-system equivalents.</p>
            ) : isAnnualDemographics(report) ? (
              <p className="hint">The agency fiscal year runs July 1 through June 30 and is named for its ending year. The report groups demographics by client, program and fiscal year. A client can appear in more than one program.</p>
            ) : usesDesExhibitEDqCalendar(report) ? (
              <p className="hint">Exhibit E uses the October–September DES reporting year. Outreach hours include qualifying in-period services for clients first served by DV Outreach under DES program precedence. Exits count enrollments with a recorded end date in the selected period, even when the client has another open enrollment.</p>
            ) : native ? (
              <>
                <p className="hint">Native DES DV uses the existing Dataverse connection.</p>
                <p className="legacy-report-unavailable">Agency fiscal and quarter labels remain blank. Sections that depend on deferred reference tables are unavailable.</p>
              </>
            ) : report.id === 'des-dv-bednight-dq-v26-0' ? (
              <p className="hint">Review bed stays for the selected DES DV monthly reporting period.</p>
            ) : ovwCalendar ? (
              <p className="hint">The OVW reporting year runs October 1–September 30 and takes the year of its end date. Q1 is October–December, Q2 is January–March, Q3 is April–June, and Q4 is July–September. The app generates monthly date references, including earlier service months needed for yearly counting. Budget and capacity figures require source data.</p>
            ) : (
              <p className="legacy-report-unavailable">Sections that require fiscal period, budget or capacity reference data are unavailable. Some original queries accept either a date range or a fiscal year and quarter. Keep those selections consistent when reference data becomes available.</p>
            )}
          </details>
        ) : null}

        {canManage ? (
          <details className="reporting-disclosure reporting-admin">
            <summary>Administrator tools</summary>
            {native ? (
              <details className="reporting-disclosure">
                <summary>IT Admin — Native DES DV Counting Setup</summary>
                <p className="hint">The reporting year resets October 1, when continuing enrollments count again. A first DV Outreach count permits one later transfer count. Shelter transitional stays are combined under their normal program names. TANF comes from the counted enrollment. These settings apply to this preview.</p>
                <fieldset disabled={selectionDisabled} className="legacy-report-controls">
                  <legend>Classification and MCBA hours</legend>
                  <label>
                    DV Outreach first yearly count
                    <select value={nativeOptions.outreachCountDate} onChange={event => {
                      setNativeOptions(current => ({ ...current, outreachCountDate: event.target.value as NativeDesDvOptions['outreachCountDate'] }))
                      clear()
                    }}>
                      <option value="service">First actual Service date (legacy Section F)</option>
                      <option value="enrollment">Program Enrollment start date</option>
                    </select>
                  </label>
                  <label>
                    <span>
                      <input type="checkbox" checked={nativeOptions.allowClientTypeFallback} onChange={event => {
                        setNativeOptions(current => ({ ...current, allowClientTypeFallback: event.target.checked }))
                        clear()
                      }} /> Use Enrollment Client Type if Date of Birth is unavailable and flag the fallback
                    </span>
                  </label>
                  <p className="hint">People Served always shows TANF Adult, TANF Child, non-TANF Adult, and non-TANF Child, including zero counts.</p>
                  <p className="hint">MCBA hours include in-period DV Outreach services for clients first served by DV Outreach under DES program precedence. Missing or invalid minutes are flagged.</p>
                </fieldset>
                <button type="button" className="secondary" disabled={selectionDisabled} onClick={() => download(JSON.stringify({ version: 1, report: report.id, nativeOptions, mappings }, null, 2), 'des-dv-native-report-setup.json', 'application/json')}>
                  Download Native Report Setup
                </button>
              </details>
            ) : null}
            <details className="reporting-disclosure">
              <summary>IT Admin — Report Mapping Setup</summary>
              <p className="hint">Defaults come from current form code and are verified against Dataverse metadata when used. Changes apply to this tab. $id uses the Dataverse GUID for joins. $hours derives hours from minutes. $enrollmentLabel derives the program from a verified parent lookup. Report output shows app Record IDs. The app generates OVW State monthly references. Other agency calendars and budget and capacity reference data remain deferred.</p>
              <fieldset disabled={selectionDisabled} className="legacy-report-controls">
                <legend>Current table bindings</legend>
                <label>
                  Legacy table
                  <select value={mappingTable} onChange={event => { setMappingTable(event.target.value); setSchema(null); clear() }}>
                    {Object.keys(mappings).map(table => <option key={table}>{table}</option>)}
                  </select>
                </label>
                <label>
                  Current Dataverse table alias
                  <input value={mappings[mappingTable].alias} onChange={event => {
                    setMappings(current => ({ ...current, [mappingTable]: { ...current[mappingTable], alias: event.target.value } }))
                    setSchema(null)
                    clear()
                  }} />
                </label>
                {(['clientLookup', 'enrollmentLookup', 'householdLookup'] as const).filter(field => field in mappings[mappingTable]).map(field => (
                  <label key={field}>
                    {field === 'clientLookup' ? 'Client Profile lookup logical column' : field === 'enrollmentLookup' ? 'Program Enrollment lookup logical column' : 'Household lookup logical column'}
                    <input value={mappings[mappingTable][field] || ''} onChange={event => {
                      setMappings(current => ({ ...current, [mappingTable]: { ...current[mappingTable], [field]: event.target.value } }))
                      clear()
                    }} />
                  </label>
                ))}
                <button type="button" className="secondary" onClick={() => void inspectSchema()}>{schemaBusy ? 'Reading metadata…' : 'Read Current Columns'}</button>
                {Object.entries(mappings[mappingTable].fields).map(([legacy, field]) => (
                  <label key={legacy}>{legacy}<input list="legacy-report-columns" value={field} onChange={event => changeField(legacy, event.target.value)} /></label>
                ))}
                <datalist id="legacy-report-columns">
                  {schema?.Attributes.map(attribute => <option key={attribute.LogicalName} value={attribute.LogicalName}>{attribute.AttributeType}</option>)}
                </datalist>
              </fieldset>
              <button type="button" className="secondary" disabled={selectionDisabled} onClick={() => download(JSON.stringify({ version: 1, mappings }, null, 2), 'compass-report-mappings.json', 'application/json')}>
                Download Mapping Configuration
              </button>
            </details>
            <details className="reporting-disclosure">
              <summary>Source SQL and report dependencies</summary>
              <p className="hint">Compare the original SQL and source tables used by this report.</p>
              {report.datasets.map(dataset => (
                <section key={dataset.name}>
                  <h4>{dataset.name}</h4>
                  <p className="hint">{plan.datasets[dataset.name].unavailable || `Tables: ${plan.datasets[dataset.name].tables.join(', ')}`}</p>
                  <pre>{dataset.sourceSql}</pre>
                </section>
              ))}
            </details>
          </details>
        ) : null}
      </div> : <div className="reporting-content"><header className="reporting-heading"><h2>Reporting</h2><p>Select a report above to choose its parameters and run it.</p></header></div>}
      {printPreview && (printPreview.View
        ? <printPreview.View blob={printPreview.blob} error={printPreview.error} filename={printPreview.filename} onClose={closePrintPreview} />
        : <div role="status">{printPreview.error || 'Preparing print preview…'} <button type="button" className="secondary" onClick={closePrintPreview}>Close</button></div>)}
      {recordTarget && <ReportRecordDialog key={recordTarget.source + recordTarget.id} access={recordAccess?.(recordTarget.source)} id={recordTarget.id} close={() => setRecordTarget(null)} />}
    </article>
  )
}
