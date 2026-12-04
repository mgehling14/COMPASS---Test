import type { LegacyReport, ReportItem, ReportMember, TableItem, TextItem } from './reportTypes'
const typeCountCells = new Set(['Textbox166', 'Textbox173', 'Textbox180', 'Textbox194', 'Textbox342',
  'Textbox201', 'Textbox208', 'Textbox349', 'Textbox328', 'Textbox335'])
// Exhibit J's legacy rows wrapped a distinct-client count in IIF(count > 0, 1, 0).
// Display that full count instead. Preserve Section B and every total verbatim.
export function prepareOvwReportLayout(report: LegacyReport): LegacyReport {
  if (report.id !== 'ovw-monthly-report-exhibit-j-v26-1') return report
  function typeCell(item: ReportItem): ReportItem {
    if (item.kind !== 'text' || !typeCountCells.has(item.name)) return item
    return { ...item, paragraphs: item.paragraphs.map((paragraph) => paragraph.map((run) => {
      const count = /^=IIF\(\s*(CountDistinct\([\s\S]*\))\s*>\s*0,\s*1,\s*0\s*\)$/i.exec(run.value.trim())
      return count ? { ...run, value: '=' + count[1] } : run
    })) }
  }
  return { ...report, items: report.items.map((item) => item.kind === 'table' && item.name === 'Tablix1'
    ? { ...item, rows: item.rows.map((row) => row.map((cell) => ({ ...cell, items: cell.items.map(typeCell) }))) } : item) }
}

// Recognize only the authored OVW DQ service summary. A changed expression falls
// back to the ordinary RDL renderer rather than dropping an unfamiliar measure.
export function ovwServiceSummary(table: TableItem) {
  if (table.dataset !== 'OVW_03_svcs' || table.name !== 'Tablix4') return undefined
  function find(members: ReportMember[]): { member: ReportMember; item: TextItem; metrics: Array<{ label: string; expression: string }> } | undefined {
    for (const member of members) {
      for (const item of member.header) {
        if (item.kind !== 'text' || item.hidden || item.toggle || item.paragraphs.flat().length !== 1) continue
        const expression = item.paragraphs[0][0].value
        if (!expression.startsWith('="The service counts below are not distinct."')) continue
        const measure = /"# of ([^"]+): "\s*&\s*(Sum\(IIF\(Fields!OVW_Services\.Value\s*=\s*"[^"]+"\s*,\s*1\s*,\s*0\s*\)\))/g
        const metrics = [...expression.matchAll(measure)].map(match => ({ label: match[1], expression: '=' + match[2] }))
        const remainder = expression.replace(/^="The service counts below are not distinct\."/, '').replace(measure, '').replace(/\bvbCrLf\b|[&\s]/g, '')
        if (metrics.length && !remainder) return { member, item, metrics }
      }
      const nested = find(member.members)
      if (nested) return nested
    }
    return undefined
  }
  return find(table.rowMembers)
}
