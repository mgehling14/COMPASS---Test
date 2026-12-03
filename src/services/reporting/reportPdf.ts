import { jsPDF } from 'jspdf'
import { autoTable } from 'jspdf-autotable'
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
  const landscape = input.sections.some(section => columnCount(section) > 5)
  const pdf = new jsPDF({ orientation: landscape ? 'landscape' : 'portrait', unit: 'pt', format: 'letter', compress: true, putOnlyUsedFonts: true })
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
    for (const line of lines) {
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
    font(14, true, green)
    const headingHeight = pdf.splitTextToSize(section.title || '', usable - 1).length * 19
    space(headingHeight + (count ? 66 : 26))
    paragraph(section.title, 14, true, green, 19)
    if (section.title) y += 5
    for (const text of section.paragraphs || []) {
      paragraph(text, 9.5, false, ink, 14)
      y += 4
    }
    if (count) {
      // Repeat the first column on each horizontal panel so wide records keep their identity.
      const maxColumns = landscape ? 7 : 5
      const columns = Array.from({ length: count }, (_, index) => index)
      const groups = [columns.slice(0, maxColumns)]
      for (let index = maxColumns; index < columns.length; index += maxColumns - 1) {
        groups.push([0, ...columns.slice(index, index + maxColumns - 1)])
      }
      for (const [index, group] of groups.entries()) {
        if (index) nextPage()
        const tableTitle = groups.length > 1 ? `${section.title} · Columns ${index ? group[1] + 1 : 1}–${group[group.length - 1] + 1} of ${count}` : section.title
        if (groups.length > 1) {
          paragraph(tableTitle, 9, true, green, 14)
          y += 4
        }
        space(46)
        const firstPage = pdf.getNumberOfPages()
        autoTable(pdf, {
          head: headers.length ? [group.map(column => headers[column] || '')] : [],
          body: rows.map(row => group.map(column => row[column] ?? '')),
          startY: y,
          margin: { left: margin, right: margin, top: contentTop + 17, bottom: footerSpace },
          theme: 'plain', showHead: 'everyPage', rowPageBreak: 'avoid',
          styles: { font: 'OpenSans', fontSize: 9, textColor: ink, cellPadding: 5, overflow: 'linebreak', valign: 'middle', lineColor: rule, lineWidth: { bottom: 0.4 } },
          headStyles: { fillColor: green, textColor: '#FFFFFF', fontStyle: 'bold', fontSize: 8.5 },
          alternateRowStyles: { fillColor: '#F1F6F2' },
          willDrawPage: () => {
            if (pdf.getNumberOfPages() > firstPage && tableTitle) {
              font(9, true, green)
              const continued = pdf.splitTextToSize(tableTitle + ' (continued)', usable)[0]
              pdf.text(continued, margin, contentTop + 8)
            }
          },
          didDrawPage: data => { if (data.cursor) y = data.cursor.y },
        })
      }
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
