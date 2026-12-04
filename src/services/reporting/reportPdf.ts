import { jsPDF } from 'jspdf'
import { __createTable as layoutTable, __drawTable as drawTable } from 'jspdf-autotable'
import leafLogo from '../../assets/report-pdf/a-new-leaf.png?inline'
import regular from '../../assets/report-pdf/OpenSans-Regular.ttf?inline'
import semibold from '../../assets/report-pdf/OpenSans-SemiBold.ttf?inline'

export type ReportPdfSection = { title: string; paragraphs?: string[]; headers?: string[]; rows?: string[][] }
export type ReportPdfInput = { title: string; subtitle: string; sections: ReportPdfSection[] }

const green = '#15594A'
const ink = '#21382F'
const muted = '#50665E'
const rule = '#C9D9D0'
const margin = 40
const contentTop = 77
const footerSpace = 53

export async function generateReportPdf(input: ReportPdfInput): Promise<Blob> {
  const columnCount = (section: ReportPdfSection) => (section.rows || []).reduce((count, row) => Math.max(count, row.length), section.headers?.length || 0)
  const widest = Math.max(0, ...input.sections.map(columnCount))
  const landscape = widest > 5
  // Keep every table as one column set. Wider reports use a larger sheet rather
  // than moving their final programs/totals into a separate horizontal panel.
  // AutoTable allocates the available width by content and wraps within cells.
  const formats = [
    { format: 'letter', width: 792 }, { format: 'legal', width: 1008 },
    { format: 'tabloid', width: 1224 }, { format: 'a2', width: 1683.78 },
    { format: 'a1', width: 2383.94 }, { format: 'a0', width: 3370.39 },
  ]
  const neededWidth = widest * 68 + 2 * margin
  const format = landscape ? formats.find(candidate => candidate.width >= neededWidth)?.format || 'a0' : 'letter'
  const pdf = new jsPDF({ orientation: landscape ? 'landscape' : 'portrait', unit: 'pt', format, compress: true, putOnlyUsedFonts: true })
  pdf.setProperties({ title: input.title, subject: input.subtitle, author: 'A New Leaf', creator: 'Compass' })
  for (const [file, data, style] of [['Regular', regular, 'normal'], ['SemiBold', semibold, 'bold']]) {
    const name = 'OpenSans-' + file + '.ttf'
    pdf.addFileToVFS(name, data.slice(data.indexOf(',') + 1))
    pdf.addFont(name, 'OpenSans', style)
  }
  const width = pdf.internal.pageSize.getWidth()
  const height = pdf.internal.pageSize.getHeight()
  const floor = height - footerSpace
  const usable = width - 2 * margin
  let y = contentTop

  function font(size: number, bold: boolean, color: string) {
    pdf.setFont('OpenSans', bold ? 'bold' : 'normal').setFontSize(size).setTextColor(color)
  }
  function nextPage() {
    pdf.addPage()
    y = contentTop
  }
  function space(points: number) {
    if (y + points > floor && y > contentTop) nextPage()
  }
  function paragraph(text: string, size: number, bold: boolean, color: string, leading: number) {
    if (!text.trim()) return
    font(size, bold, color)
    const lines: string[] = pdf.splitTextToSize(text, usable - 1)
    // When a paragraph crosses pages, keep at least two lines on either side.
    for (const [index, line] of lines.entries()) {
      const remaining = lines.length - index
      if (remaining > 1 && (index === 0 || remaining === 2)) space(2 * leading)
      space(leading)
      pdf.text(line, margin, y + size)
      y += leading
    }
  }
  paragraph(input.title, 24, true, green, 30)
  if (input.subtitle) {
    y += 6
    paragraph(input.subtitle, 10, false, muted, 15)
  }
  y += 17

  for (const section of input.sections) {
    const headers = section.headers || []
    const rows = section.rows || []
    const count = columnCount(section)
    function lineHeight(value: string, size: number, bold: boolean, leading: number) {
      if (!value.trim()) return 0
      font(size, bold, ink)
      return pdf.splitTextToSize(value, usable - 1).length * leading
    }
    const paragraphs = section.paragraphs || []
    const headingHeight = lineHeight(section.title, 14, true, 19) + (section.title ? 5 : 0)
    const introHeight = headingHeight + paragraphs.reduce((sum, value) => sum + lineHeight(value, 9.5, false, 14) + 4, 0)
    let bookmarked = false
    function introduction() {
      if (!bookmarked && section.title) {
        pdf.outline.add(null, section.title, { pageNumber: pdf.getCurrentPageInfo().pageNumber })
        bookmarked = true
      }
      paragraph(section.title, 14, true, green, 19)
      if (section.title) y += 5
      for (const value of paragraphs) {
        paragraph(value, 9.5, false, ink, 14)
        y += 4
      }
    }
    if (count) {
      const continuation = section.title + ' (continued)'
      const continuationHeight = section.title ? lineHeight(continuation, 9, true, 12) + 5 : 0
      let firstPage: number
      // Record IDs and displayed dates are atomic even inside a grouped label.
      // Reserve their measured width while allowing surrounding prose to wrap.
      font(9, false, ink)
      const columnStyles = Object.fromEntries(Array.from({ length: count }, (_, column) => {
        const tokens = rows.flatMap(row => (row[column] || '').match(/\b(?:[A-Z]{2,6}-\d+|\d{2}\/\d{2}\/\d{4})\b/g) || [])
        return [column, tokens.length ? { minCellWidth: Math.max(...tokens.map(token => pdf.getTextWidth(token))) + 11 } : {}]
      }))
      const table = layoutTable(pdf, {
        head: headers.length ? [Array.from({ length: count }, (_, column) => headers[column] || '')] : [],
        body: rows.map(row => Array.from({ length: count }, (_, column) => row[column] ?? '')),
        tableWidth: usable, horizontalPageBreak: false, columnStyles,
        startY: y,
        margin: { left: margin, right: margin, top: contentTop + continuationHeight, bottom: footerSpace },
        theme: 'plain', showHead: 'everyPage', rowPageBreak: 'avoid',
        styles: { font: 'OpenSans', fontSize: 9, textColor: ink, cellPadding: 5, overflow: 'linebreak', valign: 'middle', lineColor: rule, lineWidth: { bottom: 0.4 } },
        headStyles: { fillColor: green, textColor: '#FFFFFF', fontStyle: 'bold', fontSize: 8.5 },
        alternateRowStyles: { fillColor: false },
        didParseCell: data => {
          if (data.section === 'body' && /^(total|agency total|all programs(?: \(distinct\))?)$/i.test(String(Array.isArray(data.row.raw) ? data.row.raw[0] || '' : '').trim())) {
            data.cell.styles.fontStyle = 'bold'
            data.cell.styles.lineWidth = { top: 0.7, bottom: 0.4 }
          }
        },
        willDrawPage: () => {
          if (pdf.getNumberOfPages() > firstPage && section.title) {
            font(9, true, green)
            const lines: string[] = pdf.splitTextToSize(continuation, usable - 1)
            lines.forEach((line, i) => pdf.text(line, margin, contentTop + 9 + i * 12))
          }
        },
        didDrawPage: data => { if (data.cursor) y = data.cursor.y },
      })
      const headHeight = table.getHeadHeight(table.columns)
      const firstRowHeight = table.body[0]?.height || 0
      const availableOnFreshPage = floor - table.settings.margin.top - headHeight
      // AutoTable keeps ordinary rows whole. Reserve the actual measured first
      // row, or two lines when an oversized row must itself span pages.
      const tableStartHeight = headHeight + (firstRowHeight > availableOnFreshPage ? 34 : firstRowHeight)
      const tableHeight = headHeight + table.body.reduce((sum, row) => sum + row.height, 0)
      // Keep compact summaries intact, including their footer Total. Bound the
      // reserved space so large or heavily wrapped tables still paginate normally.
      const keepCompact = table.body.length <= 8 && tableHeight <= (floor - contentTop) / 3
      const together = introHeight + (keepCompact ? tableHeight : tableStartHeight)
      if (together <= floor - contentTop) space(together)
      else space(headingHeight + Math.min(28, introHeight - headingHeight))
      introduction()
      const beforeSpace = pdf.getNumberOfPages()
      space(tableStartHeight)
      if (beforeSpace !== pdf.getNumberOfPages() && section.title) {
        paragraph(continuation, 9, true, green, 12)
        y += 5
      }
      table.settings.startY = y
      firstPage = pdf.getNumberOfPages()
      drawTable(pdf, table)
    } else {
      space(headingHeight + Math.min(introHeight - headingHeight, 28))
      introduction()
    }
    y += 16
  }
  const pages = pdf.getNumberOfPages()
  for (let page = 1; page <= pages; page++) {
    pdf.setPage(page)
    pdf.addImage(leafLogo, 'PNG', margin, 23, 134, 134 * 238 / 1136, 'leaf-logo')
    font(10, true, green)
    pdf.text('Compass Reporting', width - margin, 42, { align: 'right' })
    pdf.setDrawColor(rule).setLineWidth(0.7)
    pdf.line(margin, 61, width - margin, 61)
    pdf.line(margin, height - 38, width - margin, height - 38)
    font(8, false, muted)
    const footerTitle = pdf.splitTextToSize(input.title, usable - 100)[0] || ''
    pdf.text(footerTitle, margin, height - 22)
    pdf.text(`Page ${page} of ${pages}`, width - margin, height - 22, { align: 'right' })
  }
  return pdf.output('blob')
}
