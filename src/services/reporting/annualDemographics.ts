import { reportDay, reportDate } from '../desDvReport'
import type { LegacyReport, ReportRow } from './reportTypes'

export const isAnnualDemographics = (report: Pick<LegacyReport, 'id'>) => report.id === 'annual-agency-demographics-dv-and-sv-v26-0'
export const annualServiceProgram = (label: string) => /^(CAAFA Outreach|REACH Center|DVHEART)/i.test(label)
const shelter = /^(Autumn House|CAAFA Shelter|Faith House|DVSTOP)$/i

// ANL month boundaries in the supplied DV/SV agency and Program Metrics SQL
// share the July–June fiscal year. Fiscal years are named by their ending year.
function fiscalYear(month: string) {
  return Number(month.slice(0, 4)) + Number(month.slice(5, 7) >= '07')
}
function month(value: unknown) {
  const day = reportDay(String(value ?? ''))
  return day == null ? '' : reportDate(day).slice(0, 7)
}

function shelterYears(enrollments: ReportRow[], asOf: string) {
  const years = new Set<number>()
  for (const row of enrollments) {
    if (!shelter.test(String(row.Program ?? ''))) continue
    const start = month(row.ServiceStartDate), end = month(row.ServiceEndDate ?? asOf)
    if (!start || !end || start > end) continue
    for (let fy = fiscalYear(start); fy <= fiscalYear(end); fy++) years.add(fy)
  }
  return years
}

// A shelter row already proves that year belongs in the parameter list.
// Reads still include every service in the selected year, and all history in
// years without a qualifying shelter enrollment (including gaps and future years).
export function redundantAnnualServiceYears(field: string, enrollments: ReportRow[], selected: number, asOf: string) {
  const years = shelterYears(enrollments, asOf)
  years.delete(selected)
  const ranges: { first: number; last: number }[] = []
  for (const year of [...years].sort((a, b) => a - b)) {
    const last = ranges[ranges.length - 1]
    if (last && last.last + 1 === year) last.last = year
    else ranges.push({ first: year, last: year })
  }
  return ranges.map(({ first, last }) => `(${field} lt ${first - 1}-07-01T00:00:00Z or ${field} ge ${last}-07-01T00:00:00Z)`).join(' and ')
}

export function annualDemographicScope(tables: Record<string, ReportRow[]>, selected: unknown, asOf: string) {
  const year = Number(selected)
  if (!/^\d{4}$/.test(String(selected)) || year < 1754) throw new Error('Choose a four-digit fiscal ending year.')
  const startMonth = (year - 1) + '-07', endMonth = year + '-06'
  const months = Array.from({ length: 12 }, (_, i) => ({
    Fiscal_Year: year, Quarter: 'Q' + (Math.floor(i / 3) + 1),
    ANL_MStart: new Date(Date.UTC(year - 1, 6 + i, 1)).toISOString().slice(0, 10),
    ANL_MEnd: new Date(Date.UTC(year - 1, 7 + i, 0)).toISOString().slice(0, 10),
  }))
  const clientIds = new Set(tables.Client_Profile.map(row => row.document_id))
  const linkedEnrollments = new Set(tables.documents.filter(row => clientIds.has(row.ParentId)).map(row => row.RecordId))
  const enrollments = tables.ProgramEnrollment.filter(row => linkedEnrollments.has(row.RecordID))
  const years = shelterYears(enrollments, asOf)
  const enrollmentIds = new Set(enrollments.map(row => row.RecordID))
  const serviceLinks = new Map(tables.Links.filter(row => enrollmentIds.has(row.LinkToId)).map(row => [row.LinkFromId, row.LinkToId]))
  const selectedEnrollments = new Set<unknown>()
  const services = tables.Services.filter(row => {
    if (!annualServiceProgram(String(row.ProgramEnrollment ?? '')) || !serviceLinks.has(row.RecordID)) return false
    const served = month(row.DateofService)
    if (!served) return false
    years.add(fiscalYear(served))
    if (served < startMonth || served > endMonth) return false
    selectedEnrollments.add(serviceLinks.get(row.RecordID))
    return true
  })
  for (const row of enrollments) {
    if (!shelter.test(String(row.Program ?? ''))) continue
    const start = month(row.ServiceStartDate), end = month(row.ServiceEndDate ?? asOf)
    if (!start || !end || start > end) continue
    if (start <= endMonth && end >= startMonth) selectedEnrollments.add(row.RecordID)
  }
  // The original parameter dataset lists distinct served years across history.
  // Only the selected year's cohort needs the full demographic calculations.
  return { years: [...years].sort((a, b) => b - a), tables: { ...tables, Ref_Dates: months,
    ProgramEnrollment: enrollments.filter(row => selectedEnrollments.has(row.RecordID)), Services: services,
    Links: tables.Links.filter(row => selectedEnrollments.has(row.LinkToId)),
    documents: tables.documents.filter(row => selectedEnrollments.has(row.RecordId)),
  } }
}
