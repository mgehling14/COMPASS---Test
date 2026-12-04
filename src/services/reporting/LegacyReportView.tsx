import ReportActionIcon from './ReportActionIcon'
import { reportColumnLabel } from './reportColumnLabels'
import { reportDatasetLabel } from './reportLabels'
import { reportDateDisplay, reportTimestampDisplay } from './reportDateDisplay'
import { Component, Fragment, createContext, useContext, useMemo, useState, type ReactNode } from 'react'
import { evaluateRdl, formatReportValue, rdlEvidenceRows } from './rdlExpressions'
import { intersectReportCell, reportTableAxes } from './rdlLayout'
import { prepareOvwReportLayout } from './ovwReportLayout'
import { legacyGroupSummaries, sharedReportColumnHeaders, type LegacyGroupSummary } from './legacyGroupLayout'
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

function textItemVisible(item: TextItem, context: ExpressionContext) {
  return !(!(item.toggle && context.globals?.ExpandDetails) && item.hidden && evaluateRdl(item.hidden.startsWith('=') ? item.hidden : item.hidden === 'true' ? '=True' : '=False', context))
}

function ItemText({ item, context, result }: { item: TextItem; context: ExpressionContext; result: LegacyReportResult }) {
  const actions = useContext(InspectRows)
  const headerText = useContext(HeaderText)
  const { displayIds } = result
  if (!textItemVisible(item, context)) return null
  return <div className="report-text-block" style={style(item.style, context)}>{item.paragraphs.map((paragraph, index) => <div className="report-text-line" key={index}>{paragraph.map((run, position) => {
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

function ReportGroupSummary({ summary, context, result }: { summary: LegacyGroupSummary; context: ExpressionContext; result: LegacyReportResult }) {
  const actions = useContext(InspectRows)
  const printAllPages = useContext(PrintAllPages)
  if (!summary.metrics.length || !textItemVisible(summary.item, context)) return null
  // PDF extraction keeps the authored labels and separators, once per program.
  if (printAllPages) return <div className="ovw-service-summary-print">{evaluateRdl(summary.item.paragraphs[0][0].value, context) as string}</div>
  return <div className="ovw-service-summary">{summary.note && <p>{summary.note}</p>}{'\n'}<dl data-single-metric={summary.metrics.length === 1 || undefined}>{summary.metrics.map(metric => {
    const displayed = formatReportValue(evaluateRdl(metric.expression, context))
    return <div key={metric.expression}><dt>{metric.label}: </dt><dd>{actions ? <button type="button" className="report-value-link" aria-label={`View contributing rows for ${metric.label}, ${displayed}`} onClick={() => {
      const rows = rdlEvidenceRows(metric.expression, context)
      actions.inspect({ title: metric.label, grain: 'calculation', rows: result.expandCalculationRows?.(rows, metric.expression) ?? rows })
    }}>{displayed}</button> : displayed}{'\n'}</dd></div>
  })}</dl></div>
}

function visibleItems(items: ReportItem[], context: ExpressionContext): boolean {
  return items.some(item => {
    if (item.kind !== 'text') return true
    if (!textItemVisible(item, context)) return false
    return item.paragraphs.some(runs => runs.some(run => String(evaluateRdl(run.value, context) ?? '').trim() !== ''))
  })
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
  const groupSummaries = useMemo(() => legacyGroupSummaries(table), [table])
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
    const authoredRowHeaders = axes.rows.some(row => row.headers.length)
    const omittedItems = new Set(groupSummaries.flatMap(summary => [...summary.omittedItems]))
    const grouped = groupSummaries.length > 0
    const rowHeaderItems = (items: ReportItem[]) => grouped ? items.filter(item => item.kind !== 'text' || !omittedItems.has(item)) : items
    const remainingHeaders = grouped ? axes.rows.flatMap(row => row.headers.flatMap(header => rowHeaderItems(header.member.header))) : []
    const hasRowHeaders = grouped ? remainingHeaders.length > 0 : authoredRowHeaders
    const rowHeaderLabel = grouped && remainingHeaders.every(item => item.kind === 'text' && item.paragraphs.flat().every(run => /^=Fields!(?:Client_ProfileID|Client_RecordID)\.Value$/.test(run.value))) ? 'Client ID' : 'Group'
    const hasColumnHeaders = axes.columns.some(column => column.headers.length)
    const sharedPrefix = sharedReportColumnHeaders(axes.columns)
    const sharedHeaders = sharedPrefix.some(header => visibleItems(header.member.header, header.context)) ? sharedPrefix : []
    // Some grouped RDLs hide their static heading text in the body. Preserve
    // its labels for PDF continuation pages without exposing hidden row values.
    const labelRow = authoredRowHeaders && !hasColumnHeaders ? table.rows.find((cells, i) => labelRows[i] && cells.filter(cell =>
      cell.items.some(item => item.kind === 'text' && item.paragraphs.some(runs => runs.some(run => run.value.trim())))).length > 1) : undefined
    const printHeaders = labelRow && [...(hasRowHeaders ? [rowHeaderLabel] : []), ...axes.columns.map(column => (labelRow[column.index]?.items || []).map(item =>
      item.kind === 'text' ? item.paragraphs.map(runs => runs.map(run => run.value).join('')).join(' ') : '').join(' ').trim())]
    const summarized = new Set<ExpressionContext>()
    return <section className={`legacy-report-section${grouped ? ' ovw-service-detail-section' : ''}`} data-report-layout={axes.columns.length + (hasRowHeaders ? 1 : 0) <= 4 || (hasRowHeaders && !context.globals?.ExpandDetails && axes.rows.length <= 8) ? 'compact' : 'wide'}><div className="legacy-report-scroll" role="region" aria-label={reportDatasetLabel(table.dataset)} tabIndex={0}><table style={style(table.style, context)}>
      <caption className={sharedHeaders.length ? 'report-table-caption' : 'legacy-report-section-name'} data-report-shared-heading={sharedHeaders.length > 0 || undefined}>{sharedHeaders.length ? sharedHeaders.map((header, index) => <Fragment key={index}><HeaderText.Provider value={true}><ReportItems items={header.member.header} context={header.context} result={result} /></HeaderText.Provider>{'\n'}</Fragment>) : reportDatasetLabel(table.dataset)}</caption>
      {printHeaders && <thead className="report-group-head"><tr>{printHeaders.map((label, i) => <th scope="col" key={i}>{reportColumnLabel(label)}</th>)}</tr></thead>}
      {hasColumnHeaders ? <thead><tr>{hasRowHeaders ? <th scope="col">{rowHeaderLabel}</th> : null}{axes.columns.map((column, index) => <th scope="col" key={index}>{column.headers.slice(sharedHeaders.length).map((header, position) => <HeaderText.Provider key={position} value={true}><ReportItems items={header.member.header} context={header.context} result={result} /></HeaderText.Provider>)}</th>)}</tr></thead> : null}
      <tbody>{(printAllPages ? axes.rows : axes.rows.slice(currentPage * 500, currentPage * 500 + 500)).map((row, rowPosition) => {
        let skip = 0
        const summaryRows = groupSummaries.flatMap(summary => {
          const header = row.headers.find(header => header.member === summary.member)
          if (!header || summarized.has(header.context)) return []
          const headingItems = summary.headingItems ?? row.headers.slice(0, row.headers.indexOf(header)).flatMap(parent => parent.member.header)
          if (!visibleItems([...headingItems, summary.item], header.context)) return []
          summarized.add(header.context)
          return [{ summary, context: header.context, headingItems }]
        })
        const bodyHeaders = grouped ? row.headers.map(header => ({ ...header, member: { ...header.member, header: rowHeaderItems(header.member.header) } })) : row.headers
        // Known grouped detail labels already appear in the visible thead.
        const skipLabels = grouped && labelRows[row.index]
        const summaryOnly = hasRowHeaders && !axes.columns.some(column => {
          const cell = table.rows[row.index]?.[column.index]
          return cell && visibleItems(cell.items, intersectReportCell(row, column, axes.context))
        })
        return <Fragment key={rowPosition}>{summaryRows.map(({ summary, context: summaryContext, headingItems }, index) => <tr key={index} data-report-summary className="ovw-service-summary-row"><th scope="row" colSpan={axes.columns.length + (hasRowHeaders ? 1 : 0)}><div className="ovw-service-summary-content"><ReportItems items={headingItems} context={summaryContext} result={result} />{'\n'}<ReportGroupSummary summary={summary} context={summaryContext} result={result} /></div></th></tr>)}{!skipLabels && <tr data-report-labels={(!hasRowHeaders && labelRows[row.index]) || undefined} data-report-summary={summaryOnly || undefined}>{hasRowHeaders ? <th scope="row" colSpan={summaryOnly ? axes.columns.length + 1 : undefined}>{bodyHeaders.map((header, index) => <ReportItems key={index} items={header.member.header} context={header.context} result={result} />)}</th> : null}{!summaryOnly && axes.columns.map((column, columnPosition) => {
          if (skip) { skip--; return null }
          const cell = table.rows[row.index]?.[column.index]
          if (!cell) throw new Error('RDL body and group hierarchy do not align.')
          skip = cell.colSpan - 1
          const current = intersectReportCell(row, column, axes.context)
          return <td key={columnPosition} colSpan={cell.colSpan} rowSpan={cell.rowSpan}><HeaderText.Provider value={labelRows[row.index]}><ReportItems items={cell.items} context={current} result={result} /></HeaderText.Provider></td>
        })}</tr>}</Fragment>
      })}</tbody>
    </table></div>{!axes.rows.length ? <p className="hint">No matching detail rows for this section.</p> : null}{!printAllPages && axes.rows.length > 500 ? <><div className="legacy-report-actions report-pager"><button type="button" className="report-action" aria-label="Previous detail page" title="Previous page" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}><ReportActionIcon name="back" /></button><span>Page {currentPage + 1} of {pageCount} • {axes.rows.length.toLocaleString()} grouped/detail rows</span><button type="button" className="report-action" aria-label="Next detail page" title="Next page" disabled={currentPage + 1 >= pageCount} onClick={() => setPage(currentPage + 1)}><ReportActionIcon name="next" /></button></div><p className="legacy-report-unavailable">Aggregates use all records; detail pages show 500 rows at a time. Download the full dataset for the complete detail list. The report PDF includes all pages of these rows.</p></> : null}</section>
  } catch (error) { return <section className="legacy-report-unavailable"><h4>{reportDatasetLabel(table.dataset)}</h4><p>Layout/calculation needs review: {String((error as Error)?.message || error)}</p></section> }
}

function ReportPanels({ items, context, result }: { items: ReportItem[]; context: ExpressionContext; result: LegacyReportResult }) {
  const panels: ReportItem[][] = []
  let pending: ReportItem[] = []
  for (const item of items) {
    pending.push(item)
    if (item.kind === 'table') { panels.push(pending); pending = [] }
  }
  if (pending.length) panels.push(pending)
  return <div className="report-panel-grid">{panels.map((panel, index) => <section className="report-panel" key={index} data-report-text-only={panel.every(item => item.kind === 'text') || undefined}><ReportItems items={panel} context={context} result={result} /></section>)}</div>
}

export default function LegacyReportView({ report: sourceReport, result, parameters, expandDetails = false, printAllPages = false, onOpenRecord }: { report: LegacyReport; result: LegacyReportResult; parameters: Record<string, unknown>; expandDetails?: boolean; printAllPages?: boolean; onOpenRecord?: OpenReportRecord }) {
  const [drill, setDrill] = useState<ReportRows | null>(null)
  const report = useMemo(() => prepareOvwReportLayout(sourceReport), [sourceReport])
  const context = useMemo<ExpressionContext>(() => ({ rows: [], parameters, scopes: Object.fromEntries(Object.entries(result.datasets).filter(([, dataset]) => !dataset.unavailable).map(([name, dataset]) => [name, dataset.rows || []])), globals: { ExecutionTime: result.generatedAt, ReportName: report.title, ReportServerUrl: '', ReportFolder: 'COMPASS Reports', ExpandDetails: expandDetails } }), [expandDetails, parameters, report.title, result])
  return <div className="legacy-report-output" data-rdl-expanded={expandDetails}><h3>{report.title}</h3><p className="hint report-generated">Generated {reportTimestampDisplay(result.generatedAt)}</p><InspectRows.Provider value={{ inspect: setDrill, openRecord: onOpenRecord }}><PrintAllPages.Provider value={printAllPages}><ReportPanels items={report.items} context={context} result={result} /></PrintAllPages.Provider></InspectRows.Provider>{drill && <ReportRowsDialog data={drill} displayIds={result.displayIds} recordSources={result.recordSources} openRecord={onOpenRecord} close={() => setDrill(null)} />}</div>
}
