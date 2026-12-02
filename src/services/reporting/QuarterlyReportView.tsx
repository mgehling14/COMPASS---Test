import { useEffect, useRef, useState } from 'react'
import { reportCsv } from '../desDvReport'
import { quarterlySummaryRows } from './quarterlyReport'
import type { QuarterlyDownload, QuarterlyReportResult, QuarterlySection } from './quarterlyTypes'
import type { ReportRow } from './reportTypes'
import './QuarterlyReports.css'

const number = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 })
const titles = { 'des-dv': 'DES DV Quarterly · Exhibit F', 'des-sv': 'DES SV Quarterly · Exhibit C', sage: 'DV and SV SAGE', voca: 'VOCA Quarterly', 'program-metrics': 'Program Metrics · DV and SV' }
function downloadQuarterlyCsv(rows: ReportRow[], filename: string) {
  const fields = [...new Set(rows.flatMap(Object.keys))]
  if (!fields.length) fields.push('No contributing records')
  const csv = reportCsv([fields, ...rows.map(row => fields.map(field => row[field] === null || row[field] === undefined ? '' : String(row[field])))])
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })), link = document.createElement('a')
  link.href = url; link.download = filename; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000)
}
const display = (value: unknown, ids: Record<string, string>, numeric = false) => value === null || value === undefined || value === '' ? '—' : numeric && typeof value === 'number' ? number.format(value) : ids[String(value).toLowerCase()] || String(value).replaceAll('CAAFA Outreach', 'DV Outreach')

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
  const shown = tab === 'summary' ? new Set(report.sections.filter(section => !section.unavailable).slice(0, 2).map(section => section.id)) : null
  const detailColumns = detail ? [...new Set(detail.rows.flatMap(Object.keys))] : []
  const visibleRows = detail?.rows.slice(detailPage * 100, (detailPage + 1) * 100) || []
  function openDetail(download: QuarterlyDownload) { setDetailPage(0); setDetail(download) }
  return <section className="legacy-report-output quarterly-output" aria-label={titles[report.family]}>
    <header className="quarterly-result-head"><div><h3>{titles[report.family]} · FY{report.period.fiscalYear} Q{report.period.quarter}</h3><p className="hint">{report.period.start} – {report.period.end} · {report.program}</p><p className="hint">Generated {new Date(result.generatedAt).toLocaleString('en-US')} · {report.period.calendar}</p></div><div className="legacy-report-actions"><button type="button" className="secondary" onClick={() => window.print()}>Print report</button><button type="button" className="secondary" onClick={() => downloadQuarterlyCsv(quarterlySummaryRows(result), `${prefix}-report.csv`)}>Export report CSV</button></div></header>
    <p className="quarterly-review-note">Review before submission. Unknown or unavailable values are shown as —; source records are never changed by running a report.</p>
    <div className="quarterly-tabs" role="tablist" aria-label="Quarterly report sections">{activeTabs.map(item => <button key={item.id} id={`quarterly-tab-${item.id}`} type="button" role="tab" aria-selected={tab === item.id} aria-controls="quarterly-panels" onClick={() => setTab(item.id)}>{item.title}</button>)}</div>
    <div className={tab === 'summary' ? 'quarterly-metrics' : 'quarterly-metrics quarterly-hidden'}>{report.metrics.map((metric, index) => { const download = report.downloads.find(item => item.id === metric.download); return <div className="quarterly-metric" key={`${metric.label}-${index}`}><span>{metric.label}</span><strong>{metric.value === null ? '—' : number.format(metric.value)}</strong><p className="hint">{metric.detail}</p>{download ? <button type="button" className="quarterly-link" disabled={!!download.unavailable} onClick={() => openDetail(download)}>View contributing rows</button> : null}</div> })}</div>
    <div id="quarterly-panels" role="tabpanel" aria-labelledby={`quarterly-tab-${tab}`}>{report.sections.map(section => <div key={section.id} className={(shown ? shown.has(section.id) : section.tab === tab) ? '' : 'quarterly-hidden'}><Section section={section} ids={result.displayIds} /></div>)}
      {report.family !== 'program-metrics' ? <div className={tab === 'downloads' ? 'quarterly-downloads' : 'quarterly-downloads quarterly-hidden'}><h4>Actual contributing records</h4><p className="hint">These downloads use the same result snapshot as the displayed report. Supporting rows can outnumber distinct clients; Contribution and CountKey explain each row’s role.</p>{report.downloads.map(download => <div className="quarterly-download" key={download.id}><div><strong>{download.title}</strong><p className="hint">{download.unavailable || download.description}</p></div><div className="legacy-report-actions"><button type="button" className="secondary" disabled={!!download.unavailable} onClick={() => openDetail(download)}>View rows</button><button type="button" className="secondary" disabled={!!download.unavailable} onClick={() => downloadQuarterlyCsv(download.rows, `${prefix}-${download.id}.csv`)}>Download CSV</button></div></div>)}</div> : null}
    </div>
    <details className="quarterly-rules"><summary>Counting rules & review notes</summary><ul>{report.rules.map((rule, index) => <li key={index}>{rule}</li>)}</ul></details>
    {result.warnings.length ? <details className="quarterly-warnings" open><summary>Data availability & calculation warnings ({result.warnings.length})</summary><ul>{result.warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul></details> : null}
    <dialog ref={dialog} className="quarterly-dialog" onClose={() => setDetail(null)} aria-labelledby="quarterly-detail-title"><div className="quarterly-dialog-head"><div><h3 id="quarterly-detail-title">{detail?.title}</h3><p className="hint">{detail?.description}</p></div><button type="button" className="secondary" onClick={() => setDetail(null)} aria-label="Close contributing rows">Close</button></div>{detail ? <><p className="hint">{detail.rows.length.toLocaleString()} source/supporting rows · {report.period.start} – {report.period.end}</p><button type="button" className="secondary" disabled={!!detail.unavailable} onClick={() => downloadQuarterlyCsv(detail.rows, `${prefix}-${detail.id}.csv`)}>Download these rows</button><div className="legacy-report-actions"><span className="hint">Rows {detail.rows.length ? detailPage * 100 + 1 : 0}–{Math.min((detailPage + 1) * 100, detail.rows.length)} of {detail.rows.length.toLocaleString()}</span><button type="button" className="secondary" disabled={detailPage === 0} onClick={() => setDetailPage(page => page - 1)}>Previous page</button><button type="button" className="secondary" disabled={(detailPage + 1) * 100 >= detail.rows.length} onClick={() => setDetailPage(page => page + 1)}>Next page</button></div><div className="legacy-report-scroll"><table><thead><tr>{detailColumns.map(field => <th key={field} scope="col">{field}</th>)}</tr></thead><tbody>{visibleRows.map((row, index) => <tr key={index}>{detailColumns.map(field => <td key={field}>{display(row[field], result.displayIds)}</td>)}</tr>)}</tbody></table>{!detail.rows.length ? <p>No contributing records in this period.</p> : null}</div></> : null}</dialog>
  </section>
}
