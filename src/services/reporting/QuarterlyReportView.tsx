import ReportActionIcon from './ReportActionIcon'
import { reportCountingUnit } from './reportCountingUnit'
import { reportFilename } from './downloadReportRows'
import { reportColumnLabel } from './reportColumnLabels'
import { metricEvidence, sectionEvidence } from './quarterlyEvidence'
import { QuarterlyEvidenceTable } from './QuarterlyEvidenceTable'
import { reportDateDisplay, reportTimestampDisplay } from './reportDateDisplay'
import { useEffect, useRef, useState } from 'react'
import { reportCsv } from '../desDvReport'
import { quarterlySummaryRows } from './quarterlyReport'
import type { QuarterlyDownload, QuarterlyReportResult, QuarterlySection } from './quarterlyTypes'
import type { ReportRow } from './reportTypes'
import './QuarterlyReports.css'

const number = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 })
const titles = { 'des-dv': 'DES DV · Exhibit F', 'des-sv': 'DES SV · Exhibit C', sage: 'DV and SV SAGE', voca: 'VOCA Quarterly', 'program-metrics': 'Program Metrics · DV and SV' }
const primaryLabels = {
  'des-dv': ['Clients counted on fiscal-year served ledger', 'Service records', 'Completed bednights', 'Service hours'],
  'des-sv': ['Clients counted on fiscal-year served ledger', 'Service records', 'Helpline calls', 'Service hours'],
  sage: ['Requesting services', 'Receiving services', 'Adults receiving safety planning', 'Children receiving safety planning'],
  voca: ['Requesting services', 'Receiving services', 'VOCA-funded service records', 'Classified direct-service records'],
  'program-metrics': ['Clients served', 'Distinct clients served, fiscal YTD', 'Bednights', 'Service hours'],
}
function qualityGroup(family: string, id: string) {
  if (family === 'voca') {
    return ['voca-requesting-clients', 'voca-receiving-clients', 'voca-client-status', 'voca-receiving-demographics', 'voca-compensation-enrollments'].includes(id) ? 'Client demographics DQ' : 'Client services DQ'
  }
  if (family === 'sage') return ['sage-requesting-clients', 'sage-receiving-clients'].includes(id) ? 'Client DQ' : 'Client services DQ'
  if (id === 'clients') return 'Client DQ'
  if (id === 'services') return 'Client services DQ'
  if (id === 'calls' && family === 'des-sv') return 'Helpline call DQ'
  if (id === 'beds') return 'Bednight DQ'
  return 'Other contributing records'
}
function qualityDescription(group: string, id: string): string {
  if (id === 'beds') return 'Bed stays supporting the bednight totals.'
  if (id === 'calls') return 'Call records included in this report.'
  if (id === 'events') return 'Events, attendance and materials included in this report.'
  if (id === 'turnaways') return 'Requests that could not be served during this period.'
  if (/services/i.test(group)) return 'Service records and recipients supporting this measure.'
  if (/client|demographics/i.test(group)) return 'Client records supporting this measure.'
  return 'Records supporting this measure.'
}
const shortLabels: Record<string, string> = { 'Clients counted on fiscal-year served ledger': 'Clients served · fiscal ledger', 'Completed bednights': 'Bednights', 'VOCA-funded service records': 'VOCA service records', 'Classified direct-service records': 'Classified direct services' }
function downloadQuarterlyCsv(rows: ReportRow[], filename: string) {
  const fields = [...new Set(rows.flatMap(Object.keys))]
  if (!fields.length) fields.push('No contributing records')
  const csv = reportCsv([fields.map(reportColumnLabel), ...rows.map(row => fields.map(field => row[field] === null || row[field] === undefined ? '' : reportDateDisplay(row[field])))])
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })), link = document.createElement('a')
  link.href = url; link.download = filename; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000)
}
const display = (value: unknown, ids: Record<string, string>, numeric = false) => value === null || value === undefined || value === '' ? '—' : numeric && typeof value === 'number' ? number.format(value) : ids[String(value).toLowerCase()] || reportDateDisplay(value).replaceAll('CAAFA Outreach', 'DV Outreach')

type OpenCell = (section: QuarterlySection, row: ReportRow, key: string) => void
function Section({ section, ids, openCell }: { section: QuarterlySection; ids: Record<string, string>; openCell: OpenCell }) {
  return <section className="quarterly-sheet"><header><h4>{section.title}</h4>{section.description ? <p className="hint">{section.description}</p> : null}</header>{section.unavailable ? <p className="legacy-report-unavailable" role="status">Unavailable: {section.unavailable}</p> : <><div className="legacy-report-scroll" role="region" aria-label={section.title} tabIndex={0}><table><thead><tr>{section.columns.map(column => <th key={column.key} className={column.numeric ? 'quarterly-number' : ''} scope="col">{reportColumnLabel(column.label)}</th>)}</tr></thead><tbody>{section.rows.length ? section.rows.map((row, index) => <tr key={index}>{section.columns.map(column => <td key={column.key} className={column.numeric ? 'quarterly-number' : ''}>{column.numeric && typeof row[column.key] === 'number' ? <button type="button" className="quarterly-value-link" title={`View records behind ${column.label.toLowerCase()}. Multiple source rows can support one distinct count.`} aria-label={`View records for ${column.label}, ${row[column.key]}`} onClick={() => openCell(section, row, column.key)}>{display(row[column.key], ids, true)}</button> : display(row[column.key], ids, column.numeric)}</td>)}</tr>) : <tr><td colSpan={Math.max(section.columns.length, 1)}>No eligible records in this period.</td></tr>}</tbody></table></div></>}</section>
}

export default function QuarterlyReportView({ result, onOpenRecord, onPrint }: { onPrint?: () => void; result: QuarterlyReportResult; onOpenRecord?: (sourceType: string, id: string) => void }) {
  const { quarterly: report } = result
  const [tab, setTab] = useState('summary'), [detail, setDetail] = useState<QuarterlyDownload | null>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { if (detail) dialog.current?.showModal(); else dialog.current?.close() }, [detail])
  const prefix = reportFilename(titles[report.family], report.period.start + ' to ' + report.period.end, '')
  const tabs = [{ id: 'summary', title: 'Summary' }, { id: 'clients', title: 'Clients & demographics' }, { id: 'services', title: report.family === 'voca' ? 'Direct services' : 'Services' }, { id: 'activity', title: 'Program activity' }, ...(report.family === 'program-metrics' ? [] : [{ id: 'downloads', title: 'Data quality checks' }])]
  const activeTabs = tabs.filter(item => ['summary', 'downloads'].includes(item.id) || report.sections.some(section => section.tab === item.id))
  const checks = new Map<string, QuarterlyDownload[]>()
  for (const download of report.downloads) {
    const group = qualityGroup(report.family, download.id)
    if (!checks.has(group)) checks.set(group, [])
    checks.get(group)!.push(download)
  }
  const ordered = primaryLabels[report.family].flatMap(label => report.metrics.filter(metric => metric.label === label))
  const primary = ordered.length ? ordered : report.metrics.slice(0, 4)
  const additional = report.metrics.filter(metric => !primary.includes(metric))
  const summary = report.sections.find(section => section.tab === 'clients') || report.sections[0]
  const serviceSection = report.sections.find(section => ['service-categories', 'sage-service-category-hours', 'program-services'].includes(section.id) && !section.unavailable)
  const hourRows = (serviceSection?.rows || []).filter(row => !row.Program || ['All programs (distinct)', 'Agency total', 'REACH Center'].includes(String(row.Program))).filter(row => (row.ServiceCategory || row.Category) && row.Category !== 'All service categories').map(row => ({ source: row, label: String(row.ServiceCategory || row.Category), hours: typeof row.Hours === 'number' && Number.isFinite(row.Hours) ? row.Hours : null })).sort((a, b) => (b.hours ?? -1) - (a.hours ?? -1)).slice(0, 6)
  const reviewWarnings = result.warnings.filter(message => /missing|invalid|unknown|mismatch|conflict|unmapped|no valid/i.test(message))
  const availabilityWarnings = result.warnings.filter(message => !reviewWarnings.includes(message))
  const maxHours = Math.max(...hourRows.map(row => row.hours ?? 0), 1)
  function openDetail(download?: QuarterlyDownload) { if (download) setDetail(download) }
  const openCell: OpenCell = (section, row, key) => openDetail(sectionEvidence(report, section, row, key))
  function metricRow(metric: typeof report.metrics[number], card = false) {
    const download = report.downloads.find(item => item.id === metric.download)
    return <div className={card ? 'quarterly-metric' : 'quarterly-measure'} key={metric.label}><span title={metric.label}>{shortLabels[metric.label] || metric.label}</span><strong>{metric.value === null ? '—' : download && !download.unavailable ? <button type="button" className="quarterly-value-link" aria-label={`View records for ${metric.label}, ${number.format(metric.value)}`} onClick={() => openDetail(metricEvidence(report, metric))}>{number.format(metric.value)}</button> : number.format(metric.value)}</strong><p className="hint">{metric.detail}</p></div>
  }
  return <section className="legacy-report-output quarterly-output" aria-label={titles[report.family]}>
    <header className="quarterly-result-head"><div><h3>{titles[report.family]} · FY{report.period.fiscalYear} Q{report.period.quarter}</h3><p className="hint">{reportDateDisplay(report.period.start)} – {reportDateDisplay(report.period.end)} · {report.program}</p><p className="quarterly-generated">Generated {reportTimestampDisplay(result.generatedAt)} · {report.period.calendar}</p></div><div className="legacy-report-actions"><button type="button" className="report-action report-action-outline" aria-label="Print report" onClick={onPrint}><ReportActionIcon name="print" /><span>Print / PDF</span></button><button type="button" className="report-action report-action-link" aria-label="Export report CSV" onClick={() => downloadQuarterlyCsv(quarterlySummaryRows(result), `${prefix}-report.csv`)}><ReportActionIcon name="file" /><span>Export CSV</span></button></div></header>
    <div className="quarterly-tabs" role="tablist" aria-label="Quarterly report sections">{activeTabs.map((item, index) => <button key={item.id} id={`quarterly-tab-${item.id}`} type="button" role="tab" aria-selected={tab === item.id} tabIndex={tab === item.id ? 0 : -1} aria-controls="quarterly-panels" onClick={() => setTab(item.id)} onKeyDown={event => { const next = event.key === 'ArrowRight' ? (index + 1) % activeTabs.length : event.key === 'ArrowLeft' ? (index + activeTabs.length - 1) % activeTabs.length : event.key === 'Home' ? 0 : event.key === 'End' ? activeTabs.length - 1 : -1; if (next >= 0) { event.preventDefault(); setTab(activeTabs[next].id); event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus() } }}>{item.title}</button>)}</div>
    {!!reviewWarnings.length && <details className="quarterly-review-actions"><summary>Records to review ({reviewWarnings.length})</summary><ul>{reviewWarnings.map((message, index) => <li key={index}>{message}</li>)}</ul>{report.family !== 'program-metrics' && <button type="button" className="report-action report-action-link" onClick={() => setTab('downloads')}><span>Data quality checks</span><ReportActionIcon name="next" /></button>}</details>}
    <div id="quarterly-panels" role="tabpanel" aria-labelledby={`quarterly-tab-${tab}`}>
      {<div className={tab === 'summary' ? 'quarterly-summary' : 'quarterly-summary quarterly-hidden'}><div className="quarterly-metrics">{primary.map(metric => metricRow(metric, true))}</div><div className="quarterly-summary-grid"><div>{summary ? <Section section={summary} ids={result.displayIds} openCell={openCell} /> : null}</div><div>{hourRows.length ? <section className="quarterly-sheet quarterly-hour-summary"><header><h4>Service hours</h4><p className="hint">Leading current categories · Recorded hours</p></header><div className="quarterly-bars">{hourRows.map(row => <div key={row.label}><div className="quarterly-bar-label"><span>{row.label}</span><strong>{row.hours === null || !serviceSection ? '—' : <button type="button" className="quarterly-value-link" onClick={() => openCell(serviceSection, row.source, 'Hours')}>{number.format(row.hours)} h</button>}</strong></div><div className="quarterly-bar-track"><div style={{ width: `${(row.hours ?? 0) / maxHours * 100}%` }} /></div></div>)}</div><button type="button" className="quarterly-link quarterly-all-services" onClick={() => setTab('services')}>View all services</button></section> : null}{additional.length ? <section className="quarterly-sheet quarterly-additional"><header><h4>Additional measures</h4></header>{additional.map(metric => metricRow(metric))}</section> : null}</div></div></div>}
      {report.sections.map(section => <div key={section.id} className={section.tab === tab ? '' : 'quarterly-hidden'}><Section section={section} ids={result.displayIds} openCell={openCell} /></div>)}
      {report.family !== 'program-metrics' && <div className={tab === 'downloads' ? 'quarterly-downloads' : 'quarterly-downloads quarterly-hidden'}>
        <p className="hint">Review the records used for this report. Each record shows how it contributes to the result.</p>
        {[...checks].map(([group, downloads]) => <section key={group}>
          <h4>{group}</h4>
          {downloads.map(download => <div className="quarterly-download" key={download.id}>
            <div><strong>{download.title}</strong><p className="hint">{download.unavailable || qualityDescription(group, download.id)}</p></div>
            <div className="legacy-report-actions">
              <button type="button" className="report-action report-action-outline" disabled={!!download.unavailable} onClick={() => openDetail(download)}><span>View rows</span><ReportActionIcon name="next" /></button>
              <button type="button" className="report-action report-action-link" aria-label="Download CSV" disabled={!!download.unavailable} onClick={() => downloadQuarterlyCsv(download.rows, `${prefix}-${download.id}.csv`)}><ReportActionIcon name="download" /><span>CSV</span></button>
            </div>
          </div>)}
        </section>)}
      </div>}
    </div>
    <p className="quarterly-review-note">Review before submission. Unavailable values remain —. Running a report never changes source records.</p>
    <details className="quarterly-rules"><summary>Counting rules & review notes</summary><ul>{report.rules.map((rule, index) => <li key={index}>{rule}</li>)}</ul></details>
    {availabilityWarnings.length ? <details className="quarterly-warnings"><summary>Data availability & calculation warnings ({availabilityWarnings.length})</summary><ul>{availabilityWarnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul></details> : null}
    <dialog ref={dialog} className="quarterly-dialog" onClose={() => setDetail(null)} aria-labelledby="quarterly-detail-title"><div className="quarterly-dialog-head"><div><h3 id="quarterly-detail-title">{detail?.title}</h3></div><button type="button" className="report-close" onClick={() => setDetail(null)} aria-label="Close contributing rows" title="Close details"><ReportActionIcon name="close" /></button></div>{detail ? <><details className="report-counting-basis"><summary>Counting basis</summary><p className="hint">{detail.description}</p><p className="hint">{reportCountingUnit(detail.title)}</p></details><QuarterlyEvidenceTable detail={detail} result={result} onOpenRecord={onOpenRecord} /></> : null}</dialog>
  </section>
}
