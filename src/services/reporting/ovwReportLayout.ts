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

type OvwDqSummary = { member: ReportMember; item: TextItem; metrics: Array<{ label: string; expression: string }>; note?: string; omittedItems: Set<TextItem> }

// Recognize only the four authored OVW DQ summaries. Unknown expressions and
// hidden summaries keep the ordinary renderer and its original visibility rules.
export function ovwDqSummary(table: TableItem): OvwDqSummary | undefined {
  const definitions: Record<string, { table: string; label: string; expression: RegExp }> = {
    OVW_02_demographics: { table: 'Tablix1', label: 'Distinct Clients', expression: /^="# of Distinct Clients: "\s*&\s*(CountDistinct\(Fields!Client_ProfileID\.Value\))$/ },
    OVW_04_bednights: { table: 'Tablix7', label: 'Bed Nights', expression: /^="Total Bednights: "\s*&\s*(SUM\(IIF\(Fields!Bednights\.Value\s*>\s*0\s*,\s*Fields!Bednights\.Value\s*,\s*NOTHING\)\))$/ },
    OVW_05_calls: { table: 'Tablix2', label: 'Calls', expression: /^="# of Calls: "\s*&\s*(Count\(Fields!Client_ProfileID\.Value\))$/ },
  }
  const definition = definitions[table.dataset]
  const services = table.dataset === 'OVW_03_svcs' && table.name === 'Tablix4'
  if (!services && (!definition || definition.table !== table.name)) return undefined
  function find(members: ReportMember[], parents: ReportItem[], scopes: ReportMember[]): OvwDqSummary | undefined {
    for (const member of members) {
      for (const item of member.header) {
        if (item.kind !== 'text' || item.hidden || item.toggle || item.paragraphs.flat().length !== 1) continue
        const expression = item.paragraphs[0][0].value
        let metrics: OvwDqSummary['metrics'] = []
        if (services && expression.startsWith('="The service counts below are not distinct."')) {
          const measure = /"# of ([^"]+): "\s*&\s*(Sum\(IIF\(Fields!OVW_Services\.Value\s*=\s*"[^"]+"\s*,\s*1\s*,\s*0\s*\)\))/g
          const remainder = expression.replace(/^="The service counts below are not distinct\."/, '').replace(measure, '').replace(/\bvbCrLf\b|[&\s]/g, '')
          if (!remainder) metrics = [...expression.matchAll(measure)].map(match => ({ label: match[1], expression: '=' + match[2] }))
        } else {
          const aggregate = definition?.expression.exec(expression)
          if (aggregate) metrics = [{ label: definition.label, expression: '=' + aggregate[1] }]
        }
        // A summary moved under a client/call subgroup must not become a program total.
        if (!metrics.length || member.expressions.length || scopes.some(scope => scope.expressions.some(expression => expression !== '=Fields!Program_Name.Value')) || parents.some(parent => parent.kind !== 'text' || parent.paragraphs.flat().some(run => run.value !== '=Fields!Program_Name.Value'))) continue
        const omittedItems = new Set<TextItem>([item, ...parents as TextItem[]])
        function omitLabels(nodes: ReportMember[]) {
          for (const node of nodes) {
            for (const label of node.header) if (label.kind === 'text' && (label.paragraphs.flat().every(run => ['Client ID Toggle', 'OVW Service Toggle'].includes(run.value)) || services && label.name === 'OVW_Services_PARENT2' && label.paragraphs.flat().every(run => run.value === '=MID(Fields!OVW_Services.Value,3)'))) omittedItems.add(label)
            omitLabels(node.members)
          }
        }
        omitLabels(table.rowMembers)
        return { member, item, metrics, note: services ? 'Service counts can include the same client more than once.' : undefined, omittedItems }
      }
      const nested = find(member.members, [...parents, ...member.header], [...scopes, member])
      if (nested) return nested
    }
    return undefined
  }
  return find(table.rowMembers, [], [])
}
