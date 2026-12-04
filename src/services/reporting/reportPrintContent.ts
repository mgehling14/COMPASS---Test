import { createElement } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import LegacyReportView from './LegacyReportView'
import { reportColumnLabel } from './reportColumnLabels'
import { reportDateDisplay, reportTimestampDisplay } from './reportDateDisplay'
import type { LegacyReport, LegacyReportResult } from './reportTypes'
import type { QuarterlyReportResult } from './quarterlyTypes'

import type { ReportPdfInput, ReportPdfSection } from './reportPdf'

export type ReportPrintContent = ReportPdfInput

const number = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 })
const text = (element: Element | null) => reportDateDisplay(element?.textContent?.replace(/\s+/g, ' ').trim() || '')

function quarterlySections(result: QuarterlyReportResult): ReportPdfSection[] {
  const { metrics, sections, rules } = result.quarterly
  const output: ReportPdfSection[] = [{
    title: 'Summary', headers: ['Measure', 'Value', 'Counting basis'],
    rows: metrics.map(metric => [reportDateDisplay(metric.label), metric.value == null ? '—' : number.format(metric.value), reportDateDisplay(metric.detail)]),
  }]
  for (const section of sections) {
    const block: ReportPdfSection = { title: reportDateDisplay(section.title), paragraphs: section.description ? [reportDateDisplay(section.description)] : [] }
    if (section.unavailable) block.paragraphs!.push('Unavailable: ' + reportDateDisplay(section.unavailable))
    else if (!section.rows.length) block.paragraphs!.push('No eligible records in this period.')
    else {
      block.headers = section.columns.map(c => reportColumnLabel(c.label))
      block.rows = section.rows.map(row => section.columns.map(c => {
        const value = row[c.key]
        if (value == null || value === '') return '—'
        if (typeof value === 'number' && c.numeric) return number.format(value)
        return result.displayIds[String(value).toLowerCase()] || reportDateDisplay(value).replaceAll('CAAFA Outreach', 'DV Outreach')
      }))
    }
    output.push(block)
  }
  if (rules.length) output.push({ title: 'Counting rules', paragraphs: rules.map(reportDateDisplay) })
  return output
}

// RDL matrices can merge cells vertically and horizontally. Retain the original
// row/column coordinates when a PDF table uses empty cells under a merged label.
function tableGrid(table: HTMLTableElement) {
  const occupied: number[] = []
  const rows = Array.from(table.rows, (row, index) => {
    const cells: string[] = []
    let col = 0
    for (const cell of row.cells) {
      while ((occupied[col] ?? 0) > index) cells[col++] = ''
      const value = cell.childElementCount > 0 && cell.querySelector('div')
        ? Array.from(cell.children).map(text).join('\n') : text(cell)
      for (let n = 0; n < cell.colSpan; n++) {
        occupied[col] = index + Math.max(1, cell.rowSpan)
        cells[col++] = n === 0 ? value : ''
      }
    }
    return cells
  })
  const headCount = table.tHead?.rows.length || 0
  const width = rows.reduce((max, row) => Math.max(max, row.length), 0)
  const headers = headCount ? Array.from({ length: width }, (_, col) => rows.slice(0, headCount).map(row => row[col]).filter(Boolean).join('\n')) : undefined
  return { headers, rows: rows.slice(headCount), bodyElements: Array.from(table.rows).slice(headCount) }
}

function renderedSections(output: HTMLElement, title: string): ReportPdfSection[] {
  const sections: ReportPdfSection[] = []
  let current: ReportPdfSection = { title: 'Report details' }
  function finish(nextTitle: string) {
    if (current.rows?.length || current.headers?.length || current.paragraphs?.length) sections.push(current)
    current = { title: nextTitle }
  }
  function paragraph(value: string) {
    if (!value) return
    if (current.rows || current.headers) finish(current.title)
    current.paragraphs ??= []
    current.paragraphs.push(value)
  }
  function visit(el: Element) {
    if (el.matches('dialog, [hidden], [aria-hidden="true"], .legacy-report-actions, .report-table-tools, .report-column-resize, .report-generated, .quarterly-generated, [role="alert"].error')) return
    if (/^H[1-6]$/.test(el.tagName)) {
      const heading = text(el)
      if (heading && heading !== title) finish(heading)
    } else if (el.tagName === 'TABLE') {
      const table = el as HTMLTableElement
      const caption = table.caption && !table.caption.classList.contains('legacy-report-section-name') ? text(table.caption) : table.getAttribute('aria-label')
      if (current.rows || current.headers) finish(current.title)
      const { headers, rows, bodyElements } = tableGrid(table)
      const readableCaption = table.caption ? text(table.caption) : caption
      const sharedHeading = table.caption?.hasAttribute?.('data-report-shared-heading') === true
      if (readableCaption && (sharedHeading || current.title === 'Report details' || table.caption?.classList.contains('legacy-report-section-name'))) {
        const demographic = readableCaption === 'Agency demographics' && headers?.[0]
        current.title = demographic || readableCaption
      } else if (caption && caption !== current.title) paragraph(caption)
      current.headers = headers
      current.rows = []
      for (const [index, row] of rows.entries()) {
        // Authored RDLs contain static section titles and column headings inside
        // the table body. Promote their labels so page breaks repeat the right headings.
        if (bodyElements[index].hasAttribute('data-report-labels')) {
          const labels = row.filter(Boolean)
          if (!labels.length) continue
          if (labels.length === 1) {
            finish(labels[0])
            continue
          }
          if (current.rows?.length || current.headers?.length) finish(current.title)
          current.headers = row
        } else {
          current.rows ??= []
          current.rows.push(row)
        }
      }
    } else if (el.tagName === 'DL') {
      for (const term of el.querySelectorAll('dt')) paragraph([text(term), text(term.nextElementSibling)].filter(Boolean).join(' '))
    } else if (el.matches('p, li') || el.tagName === 'DIV' && !el.querySelector('div, p, table, section, header, dl, h3, h4, h5, dialog')) {
      paragraph(text(el))
    } else {
      for (const child of el.children) visit(child)
    }
  }
  for (const child of output.children) visit(child)
  finish('')
  return sections
}

export function buildReportPrintContent(report: LegacyReport, result: LegacyReportResult, parameters: Record<string, unknown>, root: HTMLElement): ReportPrintContent {
  const output = root.matches('.legacy-report-output') ? root : root.querySelector<HTMLElement>('.legacy-report-output')
  if (!output) throw new Error('Run the report before opening its print preview.')
  const q = (result as Partial<QuarterlyReportResult>).quarterly
  const title = text(output.querySelector(':scope > h3, .quarterly-result-head h3')) || report.title
  const usesRange = report.parameters.some(field => field.name === 'ReportPeriodStart')
  const range = usesRange && parameters.ReportPeriodStart && parameters.ReportPeriodEnd ? [parameters.ReportPeriodStart, parameters.ReportPeriodEnd].map(reportDateDisplay).join(' – ') : ''
  const selected = report.parameters.filter(field => !field.hidden && !['ReportPeriodStart', 'ReportPeriodEnd'].includes(field.name) && parameters[field.name] != null).map(field => {
    const value = String(parameters[field.name])
    return (field.prompt || field.name) + ': ' + reportDateDisplay(field.values.find(entry => entry.value === value)?.label || value)
  })
  const generated = 'Generated ' + reportTimestampDisplay(result.generatedAt)
  let subtitle = [range, ...selected, generated].filter(Boolean).join(' · ')
  let sections: ReportPdfSection[]
  if (q) {
    subtitle = [reportDateDisplay(q.period.start) + ' – ' + reportDateDisplay(q.period.end), q.program, q.period.calendar, generated].join(' · ')
    sections = quarterlySections(result as QuarterlyReportResult)
  } else if (output.hasAttribute('data-rdl-expanded') && output.querySelector('.legacy-report-actions')) {
    // Reuse the authored matrix/group renderer on demand. Include all visible
    // groups across pages while preserving the user's detail expansion setting.
    const host = output.ownerDocument.createElement('div')
    const detached = createRoot(host)
    try {
      flushSync(() => detached.render(createElement(LegacyReportView, { report, result, parameters, expandDetails: output.dataset.rdlExpanded === 'true', printAllPages: true })))
      const printed = host.querySelector<HTMLElement>('.legacy-report-output')
      if (!printed) throw new Error('Unable to prepare the full report detail.')
      sections = renderedSections(printed, title)
    } finally {
      detached.unmount()
    }
  } else sections = renderedSections(output, title)
  if (result.warnings.length) sections.push({ title: 'Review notes', paragraphs: [...new Set(result.warnings.map(reportDateDisplay))] })
  return { title, subtitle, sections }
}
