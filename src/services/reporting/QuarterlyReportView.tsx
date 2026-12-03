import { reportDateDisplay } from './reportDateDisplay'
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
const shortLabels: Record<string, string> = { 'Clients counted on fiscal-year served ledger': 'Clients served · fiscal ledger', 'Completed bednights': 'Bednights', 'VOCA-funded service records': 'VOCA service records', 'Classified direct-service records': 'Classified direct services' }
function downloadQuarterlyCsv(rows: ReportRow[], filename: string) {
  const fields = [...new Set(rows.flatMap(Object.keys))]
  if (!fields.length) fields.push('No contributing records')
  const csv = reportCsv([fields, ...rows.map(row => fields.map(field => row[field] === null || row[field] === undefined ? '' : reportDateDisplay(row[field])))])
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })), link = document.createElement('a')
  link.href = url; link.download = filename; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000)
}
const display = (value: unknown, ids: Record<string, string>, numeric = false) => value === null || value === undefined || value === '' ? '—' : numeric && typeof value === 'number' ? number.format(value) : ids[String(value).toLowerCase()] || reportDateDisplay(value).replaceAll('CAAFA Outreach', 'DV Outreach')

function Section({ section, ids }: { section: QuarterlySection; ids: Record<string, string> }) {
  return <section className="quarterly-sheet"><header><h4>{section.title}</h4>{section.description ? <p className="hint">{section.description}</p> : null}</header>{section.unavailable ? <p className="legacy-report-unavailable" role="status">Unavailable: {section.unavailable}</p> : <div className="legacy-report-scroll"><table><thead><tr>{section.columns.map(column => <th key={column.key} className={column.numeric ? 'quarterly-number' : ''} scope="col">{column.label}</th>)}</tr></thead><tbody>{section.rows.length ? section.rows.map((row, index) => <tr key={index}>{section.columns.map(column => <td key={column.key} className={column.numeric ? 'quarterly-number' : ''}>{display(row[column.key], ids, column.numeric)}</td>)}</tr>) : <tr><td colSpan={Math.max(section.columns.length, 1)}>No eligible records in this period.</td></tr>}</tbody></table></div>}</section>
}

export default function QuarterlyReportView({ result }: { result: QuarterlyReportResult }) {
  const { quarterly: report } = result
  const [tab, setTab] = useState('summary'), [detail, setDetail] = useState<QuarterlyDownload | null>(null), [detailPage, setDetailPage] = useState(0)
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { if (detail) dialog.current?.showModal(); else dialog.current?.close() }, [detail])
  const prefix = `${report.family}-FY${report.period.fiscalYear}-Q${report.period.quarter}`
  const tabs = [{ id: 'summary', title: 'Summary' }, { id: 'clients', title: 'Clients & demographics' }, { id: 'services', title: report.family === 'voca' ? 'Direct services' : 'Services' }, { id: 'activity', title: 'Program activity' }, ...(report.family === 'program-metrics' ? [] : [{ id: 'downloads', title: 'Counted-row downloads' }])]
  const activeTabs = tabs.filter(item => ['summary', 'downloads'].includes(item.id) || report.sections.some(section => section.tab === item.id))
  const ordered = primaryLabels[report.family].flatMap(label => report.metrics.filter(metric => metric.label === label))
  const primary = ordered.length ? ordered : report.metrics.slice(0, 4)
  const additional = report.metrics.filter(metric => !primary.includes(metric))
  const summary = report.sections.find(section => section.tab === 'clients') || report.sections[0]
  const serviceSection = report.sections.find(section => ['service-categories', 'sage-service-category-hours', 'program-services'].includes(section.id) && !section.unavailable)
  const hourRows = (serviceSection?.rows || []).filter(row => !row.Program || ['All programs (distinct)', 'Agency total', 'REACH Center'].includes(String(row.Program))).filter(row => (row.ServiceCategory || row.Category) && row.Category !== 'All service categories').map(row => ({ label: String(row.ServiceCategory || row.Category), hours: typeof row.Hours === 'number' && Number.isFinite(row.Hours) ? row.Hours : null })).sort((a, b) => (b.hours ?? -1) - (a.hours ?? -1)).slice(0, 6)
  const maxHours = Math.max(...hourRows.map(row => row.hours ?? 0), 1)
  const pending = report.metrics.filter(metric => metric.value === null && /Awaiting Hanna/.test(metric.detail))
  const detailColumns = detail ? [...new Set(detail.rows.flatMap(Object.keys))] : []
  const visibleRows = detail?.rows.slice(detailPage * 100, (detailPage + 1) * 100) || []
  function openDetail(download: QuarterlyDownload) { setDetailPage(0); setDetail(download) }
  function metricRow(metric: typeof report.metrics[number], card = false) {
    const download = report.downloads.find(item => item.id === metric.download)
    return <div className={card ? 'quarterly-metric' : 'quarterly-measure'} key={metric.label}><span title={metric.label}>{shortLabels[metric.label] || metric.label}</span><strong>{metric.value === null ? '—' : number.format(metric.value)}</strong><p className="hint">{metric.detail}</p>{download ? <button type="button" className="quarterly-link" disabled={!!download.unavailable} onClick={() => openDetail(download)}>View contributing rows</button> : null}</div>
  }
  return <section className="legacy-report-output quarterly-output" aria-label={titles[report.family]}>
    {pending.length ? <div className="quarterly-pending"><strong>SAGE hour definitions pending</strong><span>Case management and advocacy await Hanna’s service lists.</span></div> : null}
    <header className="quarterly-result-head"><div><h3>{titles[report.family]} · FY{report.period.fiscalYear} Q{report.period.quarter}</h3><p className="hint">{reportDateDisplay(report.period.start)} – {reportDateDisplay(report.period.end)} · {report.program}</p><p className="quarterly-generated">Generated {new Date(result.generatedAt).toLocaleString('en-US', { month: '2-digit', day: '2-digit', year: 'numeric' })} · {report.period.calendar}</p></div><div className="legacy-report-actions"><button type="button" className="secondary" onClick={() => window.print()}>Print report</button><button type="button" className="secondary" onClick={() => downloadQuarterlyCsv(quarterlySummaryRows(result), `${prefix}-report.csv`)}>Export report CSV</button></div></header>
    <div className="quarterly-tabs" role="tablist" aria-label="Quarterly report sections">{activeTabs.map((item, index) => <button key={item.id} id={`quarterly-tab-${item.id}`} type="button" role="tab" aria-selected={tab === item.id} tabIndex={tab === item.id ? 0 : -1} aria-controls="quarterly-panels" onClick={() => setTab(item.id)} onKeyDown={event => { const next = event.key === 'ArrowRight' ? (index + 1) % activeTabs.length : event.key === 'ArrowLeft' ? (index + activeTabs.length - 1) % activeTabs.length : event.key === 'Home' ? 0 : event.key === 'End' ? activeTabs.length - 1 : -1; if (next >= 0) { event.preventDefault(); setTab(activeTabs[next].id); event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus() } }}>{item.title}</button>)}</div>
    <div id="quarterly-panels" role="tabpanel" aria-labelledby={`quarterly-tab-${tab}`}>
      {<div className={tab === 'summary' ? 'quarterly-summary' : 'quarterly-summary quarterly-hidden'}><div className="quarterly-metrics">{primary.map(metric => metricRow(metric, true))}</div><div className="quarterly-summary-grid"><div>{summary ? <Section section={summary} ids={result.displayIds} /> : null}</div><div>{hourRows.length ? <section className="quarterly-sheet quarterly-hour-summary"><header><h4>Service hours</h4><p className="hint">Leading current categories · Recorded hours</p></header><div className="quarterly-bars">{hourRows.map(row => <div key={row.label}><div className="quarterly-bar-label"><span>{row.label}</span><strong>{row.hours === null ? '—' : `${number.format(row.hours)} h`}</strong></div><div className="quarterly-bar-track"><div style={{ width: `${(row.hours ?? 0) / maxHours * 100}%` }} /></div></div>)}</div><button type="button" className="quarterly-link quarterly-all-services" onClick={() => setTab('services')}>View all services</button></section> : null}{additional.length ? <section className="quarterly-sheet quarterly-additional"><header><h4>Additional measures</h4></header>{additional.map(metric => metricRow(metric))}</section> : null}</div></div></div>}
      {report.sections.map(section => <div key={section.id} className={section.tab === tab ? '' : 'quarterly-hidden'}><Section section={section} ids={result.displayIds} /></div>)}
      {report.family !== 'program-metrics' ? <div className={tab === 'downloads' ? 'quarterly-downloads' : 'quarterly-downloads quarterly-hidden'}><h4>Actual contributing records</h4><p className="hint">Supporting rows can outnumber distinct clients. Contribution and CountKey explain how each row supports this result.</p>{report.downloads.map(download => <div className="quarterly-download" key={download.id}><div><strong>{download.title}</strong><p className="hint">{download.unavailable || download.description}</p></div><div className="legacy-report-actions"><button type="button" className="secondary" disabled={!!download.unavailable} onClick={() => openDetail(download)}>View rows</button><button type="button" className="secondary" disabled={!!download.unavailable} onClick={() => downloadQuarterlyCsv(download.rows, `${prefix}-${download.id}.csv`)}>Download CSV</button></div></div>)}</div> : null}
    </div>
    <p className="quarterly-review-note">Review before submission. Unavailable values remain —. Running a report never changes source records.</p>
    <details className="quarterly-rules"><summary>Counting rules & review notes</summary><ul>{report.rules.map((rule, index) => <li key={index}>{rule}</li>)}</ul></details>
    {result.warnings.length ? <details className="quarterly-warnings"><summary>Data availability & calculation warnings ({result.warnings.length})</summary><ul>{result.warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul></details> : null}
    <dialog ref={dialog} className="quarterly-dialog" onClose={() => setDetail(null)} aria-labelledby="quarterly-detail-title"><div className="quarterly-dialog-head"><div><h3 id="quarterly-detail-title">{detail?.title}</h3><p className="hint">{detail?.description}</p></div><button type="button" className="secondary" onClick={() => setDetail(null)} aria-label="Close contributing rows">Close</button></div>{detail ? <><p className="hint">{detail.rows.length.toLocaleString()} source/supporting rows · {reportDateDisplay(report.period.start)} – {reportDateDisplay(report.period.end)}</p><button type="button" className="secondary" disabled={!!detail.unavailable} onClick={() => downloadQuarterlyCsv(detail.rows, `${prefix}-${detail.id}.csv`)}>Download these rows</button><div className="legacy-report-actions"><span className="hint">Rows {detail.rows.length ? detailPage * 100 + 1 : 0}–{Math.min((detailPage + 1) * 100, detail.rows.length)} of {detail.rows.length.toLocaleString()}</span><button type="button" className="secondary" disabled={detailPage === 0} onClick={() => setDetailPage(page => page - 1)}>Previous page</button><button type="button" className="secondary" disabled={(detailPage + 1) * 100 >= detail.rows.length} onClick={() => setDetailPage(page => page + 1)}>Next page</button></div><div className="legacy-report-scroll"><table><thead><tr>{detailColumns.map(field => <th key={field}>{field}</th>)}</tr></thead><tbody>{visibleRows.map((row, index) => <tr key={index}>{detailColumns.map(field => <td key={field}>{display(row[field], result.displayIds)}</td>)}</tr>)}</tbody></table>{!detail.rows.length ? <p>No contributing records in this period.</p> : null}</div></> : null}</dialog>
  </section>
}
