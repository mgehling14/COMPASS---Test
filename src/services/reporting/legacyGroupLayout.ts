import { ovwDqSummary } from './ovwReportLayout'
import type { AxisLeaf } from './rdlLayout'
import type { ReportItem, ReportMember, TableItem, TextItem } from './reportTypes'

export type LegacyGroupSummary = NonNullable<ReturnType<typeof ovwDqSummary>> & { headingItems?: ReportItem[] }
type HeaderNode = { member: ReportMember; item: TextItem; parents: ReportMember[] }
const value = (item: TextItem) => item.paragraphs.flat().map(run => run.value).join('')
function headers(table: TableItem): HeaderNode[] {
  const output: HeaderNode[] = []
  function visit(members: ReportMember[], parents: ReportMember[]) {
    for (const member of members) {
      for (const item of member.header) if (item.kind === 'text') output.push({ member, item, parents })
      visit(member.members, [...parents, member])
    }
  }
  visit(table.rowMembers, [])
  return output
}

// Exact presentation adapters keep the authored aggregate expression and scope.
// Matrices and unfamiliar layouts stay with the ordinary RDL renderer.
export function legacyGroupSummaries(table: TableItem): LegacyGroupSummary[] {
  const ovw = ovwDqSummary(table)
  if (ovw) return [ovw]
  const nodes = headers(table)
  const des = table.dataset === 'DES_DV_02_bednights' && table.name === 'Tablix1' ? 'beds'
    : table.dataset === 'DES_DV_monthly_02_data' && table.name === 'Tablix3' ? 'clients'
      : table.dataset === 'DES_DV_monthly_02_MCBAHours' && table.name === 'Tablix6' ? 'hours' : undefined
  if (des) {
    for (const { member, item, parents } of nodes) {
      if (item.hidden || item.toggle || item.paragraphs.flat().length !== 1 || member.expressions.length || parents.some(parent => parent.expressions.some(expression => expression !== '=Fields!Program_Name.Value') || parent.header.some(header => header.kind !== 'text' || value(header) !== '=Fields!Program_Name.Value'))) continue
      const expression = value(item)
      const beds = des === 'beds' && /^="Total Bednights: "\s*&\s*(SUM\(IIF\(Fields!Bednights\.Value\s*>\s*0\s*,\s*Fields!Bednights\.Value\s*,\s*0\)\))$/.exec(expression)
      const clients = des === 'clients' && /^="(Total Clients Served|Distinct clients exited): "\s*&\s*(CountDistinct\(Fields!Client_RecordID\.Value\))$/.exec(expression)
      const hours = des === 'hours' && /^="Total Clients Served: "\s*&\s*(CountDistinct\(Fields!Client_ProfileID\.Value\))\s*&\s*"   Total MCBA Hours: "\s*&\s*(Sum\(Fields!MCBA_Hours_Served\.Value\))$/.exec(expression)
      const metrics = beds ? [{ label: 'Bed Nights', expression: '=' + beds[1] }]
        : clients ? [{ label: clients[1] === 'Distinct clients exited' ? 'Distinct Clients Exited' : 'Clients Served', expression: '=' + clients[2] }]
          : hours ? [{ label: 'Clients Served', expression: '=' + hours[1] }, { label: 'Outreach Service Hours', expression: '=' + hours[2] }] : []
      if (!metrics.length) continue
      const omittedItems = new Set<TextItem>([item, ...parents.flatMap(parent => parent.header as TextItem[]), ...nodes.filter(node => value(node.item) === 'ID').map(node => node.item)])
      return [{ member, item, metrics, omittedItems }]
    }
    return []
  }
  if (table.dataset === 'DVSV_Services' && table.name === 'Tablix2') {
    const category = nodes.find(node => node.item.name === 'ServiceCategoryPARENT' && value(node.item) === '=Fields!ServiceCategory.Value' && node.member.expressions.join() === '=Fields!ServiceCategory.Value')
    const outer = nodes.find(node => node.item.name === 'Textbox73' && value(node.item) === '="Total Services: " & Count(Fields!svcs_RecordID.Value)')
    const service = nodes.find(node => node.item.name === 'ServiceCHILD' && value(node.item) === '=Fields!Service.Value' && node.member.expressions.join() === '=Fields!Service.Value')
    const inner = nodes.find(node => node.item.name === 'Textbox79' && value(node.item) === '="Total Count: " & Count(Fields!svcs_RecordID.Value)')
    if (!category || !outer || !service || !inner || [category, outer, service, inner].some(node => node.item.paragraphs.flat().length !== 1) || outer.item.hidden || outer.item.toggle || outer.parents.some(parent => parent.expressions.some(expression => expression !== '=Fields!ServiceCategory.Value')) || inner.parents.some(parent => parent.expressions.some(expression => !['=Fields!ServiceCategory.Value', '=Fields!Service.Value'].includes(expression)))) return []
    const omittedItems = new Set<TextItem>([category.item, outer.item, service.item, inner.item, ...nodes.filter(node => ['Textbox72', 'Textbox28', 'Textbox78'].includes(node.item.name) && ['Count of Services', 'Toggle by Service'].includes(value(node.item))).map(node => node.item)])
    return [
      { member: outer.member, item: outer.item, metrics: [{ label: 'Service Records', expression: '=Count(Fields!svcs_RecordID.Value)' }], omittedItems, headingItems: [category.item] },
      { member: inner.member, item: inner.item, metrics: [{ label: 'Service Records', expression: '=Count(Fields!svcs_RecordID.Value)' }], omittedItems, headingItems: [service.item] },
    ]
  }
  if (table.dataset === 'dvshelter_exceptions' && table.name === 'Tablix2') {
    const category = nodes.find(node => node.item.name === 'Exception2' && value(node.item) === '=Fields!Exception.Value' && node.member.expressions.join() === '=Fields!Exception.Value' && !node.item.hidden && !node.item.toggle && node.item.paragraphs.flat().length === 1)
    if (!category || category.parents.some(parent => parent.expressions.length)) return []
    const omittedItems = new Set([category.item, ...nodes.filter(node => node.item.name === 'Textbox56' && value(node.item) === 'Exception').map(node => node.item)])
    // The real category Count expression is in the body and stays there untouched.
    return [{ member: category.member, item: category.item, metrics: [], omittedItems, headingItems: [category.item] }]
  }
  return []
}

// Only identical authored ancestors can become a common table heading. Keep at
// least one leaf header per column, including when all visible text looks alike.
export function sharedReportColumnHeaders(columns: Pick<AxisLeaf, 'headers'>[]) {
  if (columns.length < 2) return []
  const first = columns[0].headers
  const limit = Math.min(...columns.map(column => column.headers.length)) - 1
  let shared = 0
  while (shared < limit && first[shared].member.header.every(item => item.kind === 'text') && columns.every(column => column.headers[shared].member === first[shared].member && column.headers[shared].context === first[shared].context)) shared++
  return first.slice(0, shared)
}
