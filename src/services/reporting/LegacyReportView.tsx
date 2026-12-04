import ReportTableTools from './ReportTableTools'
import { reportColumnLabel } from './reportColumnLabels'
import ColumnResizeHandle from './ColumnResizeHandle'
import { reportDatasetLabel } from './reportLabels'
import { reportDateDisplay } from './reportDateDisplay'
import { Component, createContext, useContext, useMemo, useState, type ReactNode } from 'react'
import { evaluateRdl, formatReportValue, rdlEvidenceRows } from './rdlExpressions'
import { intersectReportCell, reportTableAxes } from './rdlLayout'
import { prepareOvwReportLayout } from './ovwReportLayout'
import type { ExpressionContext, LegacyReport, LegacyReportResult, ReportItem, ReportStyle, TableItem, TextItem } from './reportTypes'

import { reportRecordTarget } from './reportRecordTarget'
import ReportRowsDialog, { type OpenReportRecord, type ReportRows } from './ReportRowsDialog'

const HeaderText = createContext(false)
const PrintAllPages = createContext(false)
const InspectRows = createContext<{ inspect: (data: ReportRows) => void; openRecord?: OpenReportRecord } | null>(null)

class ReportSectionBoundary extends Component<{ children: ReactNode; label: string }, { message: string }> {
  state = { message: '' }
  static getDerivedStateFromError(error: Error) { return { message: error.message } }
  render() { return this.state.message ? <section className="legacy-report-unavailable"><h4>{this.props.label}</h4><p>Report expression needs review: {this.state.message}</p><p>No zero value has been substituted.</p></section> : this.props.children }
}

function ItemText({ item, context, result }: { item: TextItem; context: ExpressionContext; result: LegacyReportResult }) {
  const actions = useContext(InspectRows)
  const headerText = useContext(HeaderText)
  const { displayIds } = result
  if (item.hidden && evaluateRdl(item.hidden.startsWith('=') ? item.hidden : item.hidden === 'true' ? '=True' : '=False', context)) return null
  return <div style={style(item.style, context)}>{item.paragraphs.map((paragraph, index) => <div key={index}>{paragraph.map((run, position) => {
    const value = evaluateRdl(run.value, context), displayed = typeof value === 'string' && displayIds[value] ? displayIds[value] : reportDateDisplay(formatReportValue(value, run.style.Format || item.style.Format))
    const field = /^=Fields!(\w+)\.Value$/i.exec(run.value)?.[1] ?? ''
    const target = actions?.openRecord && reportRecordTarget(field, value, result.recordSources)
    if (target) return <button type="button" key={position} className="impact-roster-record-link" onClick={() => actions.openRecord?.(target.source, target.id)}>{displayed}</button>
    const aggregate = /\b(?:countdistinct|countrows|count|sum|avg|max|min|first|last)\s*\(/i.test(run.value)
    if (actions && run.value.startsWith('=') && (aggregate || (typeof value === 'number' && /Fields!/i.test(run.value))) && displayed) {
      return <button type="button" key={position} className="report-value-link" title="View contributing rows" onClick={() => {
        const rows = rdlEvidenceRows(run.value, context)
        actions.inspect({ title: 'Calculation details · ' + displayed, grain: 'calculation', rows: result.expandCalculationRows?.(rows, run.value) ?? rows })
      }}>{displayed}</button>
    }
    return <span key={position} style={style(run.style, context)}>{headerText ? reportColumnLabel(displayed) : displayed}</span>
  })}</div>)}</div>
}
function style(values: ReportStyle, context: ExpressionContext): React.CSSProperties {
  const value = (key: string) => values[key] ? String(evaluateRdl(values[key], context)) : undefined
  return { backgroundColor: value('BackgroundColor'), color: value('Color'), fontSize: value('FontSize'), fontWeight: value('FontWeight') as React.CSSProperties['fontWeight'], fontStyle: value('FontStyle'), textAlign: value('TextAlign') as React.CSSProperties['textAlign'], whiteSpace: 'pre-wrap' }
}
function ReportItems({ items, context, result }: { items: ReportItem[]; context: ExpressionContext; result: LegacyReportResult }) {
  return <>{items.map((item, index) => <ReportSectionBoundary key={`${item.name}-${index}-${reportDateDisplay(result.generatedAt)}`} label={item.name}>{item.kind === 'text' ? <ItemText item={item} context={context} result={result} /> : <ReportTable table={item} context={context} result={result} />}</ReportSectionBoundary>)}</>
}
function ReportTable({ table, context, result }: { table: TableItem; context: ExpressionContext; result: LegacyReportResult }) {
  const printAllPages = useContext(PrintAllPages)
  const [page, setPage] = useState(0)
  const labelRows = useMemo(() => table.rows.map(cells => cells.every(cell =>
    cell.items.every(item => item.kind === 'text' && item.paragraphs.every(runs => runs.every(run => !run.value.startsWith('=')))))),
  [table])
  const computed = useMemo(() => {
    try {
      const dataset = result.datasets[table.dataset]
      if (!dataset || dataset.unavailable) return { error: dataset?.unavailable || `Dataset ${table.dataset} is unavailable.` }
      return { axes: reportTableAxes(table, dataset.rows || [], context) }
    } catch (error) { return { error: String((error as Error)?.message || error) } }
  }, [context, result, table])
  if (computed.error || !computed.axes) return <section className="legacy-report-unavailable"><h4>{reportDatasetLabel(table.dataset)}</h4><p>{computed.error}</p><p>No zero totals have been substituted for this unavailable section.</p></section>
  const axes = computed.axes
  const pageCount = Math.max(1, Math.ceil(axes.rows.length / 500)), currentPage = Math.min(page, pageCount - 1)
  try {
    const hasRowHeaders = axes.rows.some((row) => row.headers.length), hasColumnHeaders = axes.columns.some((column) => column.headers.length)
    // Some grouped RDLs hide their static heading text in the body. Preserve
    // its labels for PDF continuation pages without exposing hidden row values.
    const labelRow = hasRowHeaders && !hasColumnHeaders ? table.rows.find((cells, i) => labelRows[i] && cells.filter(cell =>
      cell.items.some(item => item.kind === 'text' && item.paragraphs.some(runs => runs.some(run => run.value.trim())))).length > 1) : undefined
    const printHeaders = labelRow && ['Group', ...axes.columns.map(column => (labelRow[column.index]?.items || []).map(item =>
      item.kind === 'text' ? item.paragraphs.map(runs => runs.map(run => run.value).join('')).join(' ') : '').join(' ').trim())]
    return <section className="legacy-report-section"><ReportTableTools /><div className="legacy-report-scroll" role="region" aria-label={reportDatasetLabel(table.dataset)} tabIndex={0}><table style={style(table.style, context)}>
      <caption className="legacy-report-section-name">{reportDatasetLabel(table.dataset)}</caption>
      {printHeaders && <thead hidden><tr>{printHeaders.map((label, i) => <th scope="col" key={i}>{reportColumnLabel(label)}</th>)}</tr></thead>}
      {hasColumnHeaders ? <thead><tr>{hasRowHeaders ? <th scope="col">Group</th> : null}{axes.columns.map((column, index) => <th scope="col" key={index}>{column.headers.map((header, position) => <HeaderText.Provider key={position} value={true}><ReportItems items={header.member.header} context={header.context} result={result} /></HeaderText.Provider>)}<ColumnResizeHandle /></th>)}</tr></thead> : null}
      <tbody>{(printAllPages ? axes.rows : axes.rows.slice(currentPage * 500, currentPage * 500 + 500)).map((row, rowPosition) => {
        let skip = 0
        return <tr key={rowPosition} data-report-labels={(!hasRowHeaders && labelRows[row.index]) || undefined}>{hasRowHeaders ? <th scope="row">{row.headers.map((header, index) => <ReportItems key={index} items={header.member.header} context={header.context} result={result} />)}</th> : null}{axes.columns.map((column, columnPosition) => {
          if (skip) { skip--; return null }
          const cell = table.rows[row.index]?.[column.index]
          if (!cell) throw new Error('RDL body and group hierarchy do not align.')
          skip = cell.colSpan - 1
          const current = intersectReportCell(row, column, axes.context)
          return <td key={columnPosition} colSpan={cell.colSpan} rowSpan={cell.rowSpan}><HeaderText.Provider value={labelRows[row.index]}><ReportItems items={cell.items} context={current} result={result} /></HeaderText.Provider>{labelRows[row.index] && cell.colSpan === 1 ? <ColumnResizeHandle /> : null}</td>
        })}</tr>
      })}</tbody>
    </table></div>{!axes.rows.length ? <p className="hint">No matching detail rows for this section.</p> : null}{!printAllPages && axes.rows.length > 500 ? <><div className="legacy-report-actions"><button type="button" className="secondary" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>Previous detail page</button><span>Page {currentPage + 1} of {pageCount} • {axes.rows.length.toLocaleString()} grouped/detail rows</span><button type="button" className="secondary" disabled={currentPage + 1 >= pageCount} onClick={() => setPage(currentPage + 1)}>Next detail page</button></div><p className="legacy-report-unavailable">Aggregates use all records; detail pages show 500 rows at a time. Download the full dataset for the complete detail list. The report PDF includes all pages of these rows.</p></> : null}</section>
  } catch (error) { return <section className="legacy-report-unavailable"><h4>{reportDatasetLabel(table.dataset)}</h4><p>Layout/calculation needs review: {String((error as Error)?.message || error)}</p></section> }
}
export default function LegacyReportView({ report: sourceReport, result, parameters, expandDetails = false, printAllPages = false, onOpenRecord }: { report: LegacyReport; result: LegacyReportResult; parameters: Record<string, unknown>; expandDetails?: boolean; printAllPages?: boolean; onOpenRecord?: OpenReportRecord }) {
  const [drill, setDrill] = useState<ReportRows | null>(null)
  const report = useMemo(() => prepareOvwReportLayout(sourceReport), [sourceReport])
  const context = useMemo<ExpressionContext>(() => ({ rows: [], parameters, scopes: Object.fromEntries(Object.entries(result.datasets).filter(([, dataset]) => !dataset.unavailable).map(([name, dataset]) => [name, dataset.rows || []])), globals: { ExecutionTime: result.generatedAt, ReportName: report.title, ReportServerUrl: '', ReportFolder: 'COMPASS Reports', ExpandDetails: expandDetails } }), [expandDetails, parameters, report.title, result])
  return <div className="legacy-report-output" data-rdl-expanded={expandDetails}><h3>{report.title}</h3><p className="hint">Generated {reportDateDisplay(result.generatedAt)}. Current program labels are shown; source calculations use compatibility labels to preserve legacy grouping.</p><InspectRows.Provider value={{ inspect: setDrill, openRecord: onOpenRecord }}><PrintAllPages.Provider value={printAllPages}><ReportItems items={report.items} context={context} result={result} /></PrintAllPages.Provider></InspectRows.Provider>{drill && <ReportRowsDialog data={drill} displayIds={result.displayIds} recordSources={result.recordSources} openRecord={onOpenRecord} close={() => setDrill(null)} />}</div>
}
