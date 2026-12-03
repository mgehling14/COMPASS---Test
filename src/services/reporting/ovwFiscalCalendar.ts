import type { LegacyReport, ReportRow } from './reportTypes'

// OVW and the DES DV Exhibit E DQ source views use the same October-reset State_* calendar.
export function usesOvwFiscalCalendar(report: Pick<LegacyReport, 'id'>): boolean {
  return ['ovw-monthly-report-exhibit-j-v26-1', 'ovw-dq-report-v26-1'].includes(report.id)
}

export function usesDesExhibitEDqCalendar(report: Pick<LegacyReport, 'id'>): boolean {
  return ['des-dv-client-dq-exhibit-e-v25-0', 'des-dv-client-exits-dq-exhibit-e-v25-0'].includes(report.id)
}

function date(value: unknown): string {
  const text = String(value ?? '').trim().slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return ''
  const [year, month, day] = text.split('-').map(Number)
  if (year < 1900 || year > 9998 || month < 1 || month > 12 || day < 1) return ''
  return new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10) === text ? text : ''
}

// The original DQ queries rank and aggregate by client across their full
// history. Narrow the starting profile table to potential result clients only;
// every earlier enrollment and service for those clients remains in the query.
export function desExhibitEDqClients(tables: Record<string, ReportRow[]>, parameters: Record<string, unknown>): ReportRow[] {
  const start = date(parameters.ReportPeriodStart), end = date(parameters.ReportPeriodEnd)
  const clients = tables.Client_Profile || []
  if (!start || !end || start > end) return clients
  const inPeriod = (day: string) => day >= start && day <= end
  const monthStart = (value: unknown) => date(value).slice(0, 7) + '-01'
  const enrollmentIds = new Set<unknown>()
  // A first served month can only be a source start/service month or
  // October of a carryover year. Keep all profiles when October is selected.
  const october = start.slice(0, 4) + '-10-01'
  if (inPeriod(october) || inPeriod((Number(start.slice(0, 4)) + 1) + '-10-01')) return clients
  for (const row of tables.ProgramEnrollment || []) {
    if (inPeriod(monthStart(row.ServiceStartDate))) enrollmentIds.add(row.RecordID)
  }
  const serviceIds = new Set((tables.Services || []).filter(row => inPeriod(monthStart(row.DateofService))).map(row => row.RecordID))
  for (const link of tables.Links || []) if (serviceIds.has(link.LinkFromId)) enrollmentIds.add(link.LinkToId)
  const clientIds = new Set((tables.documents || []).filter(row => enrollmentIds.has(row.RecordId)).map(row => row.ParentId))
  return clients.filter(row => clientIds.has(row.document_id))
}

// The served view ranks the earliest outreach service per client and fiscal year.
// Within one enrollment/year later services have identical enrollment status flags.
// Original order resolves equally dated service ties, as in the compiled view.
export function desExhibitEDqServedScope(tables: Record<string, ReportRow[]>, parameters: Record<string, unknown>) {
  const clients = desExhibitEDqClients(tables, parameters)
  const clientIds = new Set(clients.map(row => row.document_id))
  const documents = (tables.documents || []).filter(row => clientIds.has(row.ParentId))
  const enrolled = new Set(documents.map(row => row.RecordId))
  const links = (tables.Links || []).filter(row => enrolled.has(row.LinkToId))
  const parents = new Map(links.map(row => [row.LinkFromId, row.LinkToId]))
  const earliest = new Map<string, { when: string; id: unknown }>()
  for (const row of tables.Services || []) {
    const parent = parents.get(row.RecordID), when = date(row.DateofService)
    if (!parent || !when || !/^CAAFA Outreach/i.test(String(row.ProgramEnrollment ?? ''))) continue
    const key = String(parent) + '|' + (Number(when.slice(0, 4)) + Number(when.slice(5, 7) >= '10'))
    const existing = earliest.get(key)
    if (!existing || when < existing.when) earliest.set(key, { when, id: row.RecordID })
  }
  const serviceIds = new Set([...earliest.values()].map(row => row.id))
  return { ...tables, Client_Profile: clients, documents, ProgramEnrollment: (tables.ProgramEnrollment || []).filter(row => enrolled.has(row.RecordID)),
    Links: links.filter(row => serviceIds.has(row.LinkFromId)), Services: (tables.Services || []).filter(row => serviceIds.has(row.RecordID)) }
}

export function ovwFiscalPeriod(value: string): { fiscalYear: number; quarter: string } {
  const valid = date(value)
  if (!valid) throw new Error('A valid date is required for the OVW fiscal calendar.')
  const year = Number(valid.slice(0, 4)), month = Number(valid.slice(5, 7))
  return { fiscalYear: month >= 10 ? year + 1 : year, quarter: `Q${Math.floor(((month + 2) % 12) / 3) + 1}` }
}

export function buildOvwFiscalCalendar(parameters: Record<string, unknown>, services: ReportRow[], enrollmentHistory?: { rows: ReportRow[]; asOf: string }): ReportRow[] {
  const start = date(parameters.ReportPeriodStart), end = date(parameters.ReportPeriodEnd)
  if (!start || !end || start > end) throw new Error('Choose a valid OVW report start/end date range.')
  const months = new Set<string>()
  // Supply every month of each requested fiscal year, even for an empty report.
  for (let fiscal = ovwFiscalPeriod(start).fiscalYear; fiscal <= ovwFiscalPeriod(end).fiscalYear; fiscal++) {
    for (let index = 0; index < 12; index++) months.add(new Date(Date.UTC(fiscal - 1, 9 + index, 1)).toISOString().slice(0, 7))
  }
  // OVW's original views join Ref_Dates only on Services.DateofService. Include
  // ALL source service months, not just the selected period: earlier services
  // determine the first yearly count and also qualify later stays/exits.
  // Unused historical months cannot join a service, so need not be materialized.
  for (const service of services) {
    const value = date(service.DateofService)
    if (value) months.add(value.slice(0, 7))
  }
  // Exhibit E joins every qualifying enrollment month, including carryovers.
  // Cover the continuous source history so earlier rankings and period exits
  // remain visible even when no service occurred in an intervening month.
  if (enrollmentHistory) {
    let earliest = start, latest = end
    for (const row of enrollmentHistory.rows) {
      const from = date(row.ServiceStartDate)
      if (!from) continue
      if (from < earliest) earliest = from
      const through = date(row.ServiceEndDate) || enrollmentHistory.asOf
      if (from > latest) latest = from
      if (through > latest) latest = through
    }
    const cursor = new Date(earliest.slice(0, 7) + '-01T00:00:00Z')
    const lastMonth = latest.slice(0, 7)
    while (cursor.toISOString().slice(0, 7) <= lastMonth) {
      months.add(cursor.toISOString().slice(0, 7))
      cursor.setUTCMonth(cursor.getUTCMonth() + 1)
    }
  }
  return [...months].sort().map((month) => {
    const start = `${month}-01`, [year, number] = month.split('-').map(Number)
    const { fiscalYear, quarter } = ovwFiscalPeriod(start)
    return { Fiscal_Year: fiscalYear, Quarter: quarter, State_MStart: start,
      State_MEnd: new Date(Date.UTC(year, number, 0)).toISOString().slice(0, 10),
      ANL_MStart: null, ANL_MEnd: null }
  })
}
