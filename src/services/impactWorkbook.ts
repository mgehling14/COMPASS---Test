import type { ServiceDrilldownRow } from './serviceDrilldownModel'
import { groupServiceDrilldown, summarizeServiceDrilldown } from './serviceDrilldownModel'
import type { ActiveRosterRow } from './activeClientRoster'
export const SERVICE_EXPORT_COLUMNS = ['Staff', 'Client Id', 'Client Name', 'Program Name', 'Program Start Date', 'Program End Date', 'Date of Service', 'Service Category', 'Service', 'Service Detail', 'Funder', 'Service Hours', 'Service Notes']
export const serviceExportRow = (r: ServiceDrilldownRow) => [r.staff || 'Staff not recorded', r.clientRecordId, r.clientName, r.program, r.programStartDate, r.programEndDate, r.date, r.category, r.service, r.serviceDetail, r.funder, r.minutes / 60, r.notes]
export function uniqueSheetName(value: string, used: Set<string>) {
  const base = value.replace(/[\\/?*[\]:]/g, ' ').trim().replace(/^'+|'+$/g, '') || 'Staff'
  let name = base.slice(0, 31), suffix = 1
  while (used.has(name.toLowerCase())) { const end = ` (${++suffix})`; name = base.slice(0, 31 - end.length) + end }
  used.add(name.toLowerCase()); return name
}
type ExportTab = { name: string; rows: Array<Array<string | number>>; widths?: number[] }
export async function downloadImpactWorkbook(tabs: ExportTab[], filename: string) {
  const XLSX = await import('xlsx'), book = XLSX.utils.book_new(), used = new Set<string>()
  for (const tab of tabs) {
    const sheet = XLSX.utils.aoa_to_sheet(tab.rows)
    sheet['!cols'] = tab.rows[0]?.map((_, index) => ({ wch: tab.widths?.[index] || 25 }))
    sheet['!rows'] = tab.rows.map((row) => ({ hpt: Math.min(409, Math.max(30, ...row.map((cell, index) => String(cell).split(/\r?\n/).reduce((lines, line) => lines + Math.max(1, Math.ceil(line.length / Math.max(8, (tab.widths?.[index] || 25) - 3))), 0) * 15 + 8))) }))
    sheet['!autofilter'] = { ref: sheet['!ref'] || 'A1' }
    XLSX.utils.book_append_sheet(book, sheet, uniqueSheetName(tab.name, used))
  }
  // Community SheetJS writes values and row heights; explicitly set OOXML wrapText for every cell style.
  const container = XLSX.CFB.read(new Uint8Array(XLSX.write(book, { type: 'array', bookType: 'xlsx' })), { type: 'array' })
  const styles = XLSX.CFB.find(container, '/xl/styles.xml')
  if (!styles?.content) throw new Error('Workbook styles could not be created.')
  const xml = new TextDecoder().decode(new Uint8Array(styles.content as Uint8Array)).replace(/<cellXfs([^>]*)>([\s\S]*?)<\/cellXfs>/, (_all: string, attrs: string, content: string) => `<cellXfs${attrs}>${content.replace(/<xf([^>]*?)\/>/g, '<xf$1 applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf>')}</cellXfs>`)
  XLSX.CFB.utils.cfb_add(container, '/xl/styles.xml', new TextEncoder().encode(xml))
  const data = XLSX.CFB.write(container, { type: 'array', fileType: 'zip' })
  const url = URL.createObjectURL(new Blob([new Uint8Array(data)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
  const anchor = document.createElement('a'); anchor.href = url; anchor.download = filename; document.body.appendChild(anchor); anchor.click(); anchor.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000)
}
export function exportServiceWorkbook(rows: ServiceDrilldownRow[], filename = 'Service Drilldown.xlsx', scope: string[] = []) {
  const summary = summarizeServiceDrilldown(rows), groups = groupServiceDrilldown(rows)
  return downloadImpactWorkbook([{ name: 'Aggregates', rows: [['Service Category', 'Service Count', 'Service Hours', 'Distinct Clients'], ['Overall', summary.count, summary.hours, summary.clients], ...summary.categories.map((r) => [r.category, r.count, r.hours, r.clients]), [], ['Staff', 'Service Count', 'Service Hours', 'Distinct Clients'], ...groups.map((r) => [r.staff, r.count, r.hours, r.clients])] }, ...groups.map((group) => ({ name: group.staff, widths: [25, 20, 30, 25, 18, 18, 18, 35, 35, 35, 25, 18, 120], rows: [SERVICE_EXPORT_COLUMNS, ...group.categories.flatMap((category) => category.rows.map(serviceExportRow))] })), ...(scope.length ? [{ name: 'Scope', rows: scope.map((value) => [value]) }] : [])], filename)
}
export function exportRosterWorkbook(rows: ActiveRosterRow[]) {
  return downloadImpactWorkbook([{ name: 'Active Client Roster', rows: [['Client Id', 'Client Name', 'DOB', 'Program', 'Program Enrollment', 'Program Start Date', 'Program End Date', 'Staff Assigned', 'Service', 'Service Date', 'Service Category', 'Service Record', 'Bed Enrollment', 'Check In', 'Check Out', 'Bed Number'], ...rows.map((r) => [r.clientRecordId, r.clientName, r.clientDob, r.program, r.enrollmentRecordId, r.programStartDate, r.programEndDate, r.staffAssigned, r.service, r.serviceDate, r.serviceCategory, r.serviceRecordId, r.bedEnrollmentRecordId, r.checkInDate, r.checkOutDate, r.bedNumber])] }], 'Active Client Roster.xlsx')
}
