import { readImpactRows } from './impactMetrics'
import { excludeArchived } from './archive'
import { PROGRAM_ENROLLMENT_FIELDS } from './programEnrollment'
export type ImpactHistoryEnrollment = { id: string; clientId: string; program: string; start: string; end: string }
export type ImpactHistoryService = { clientId: string; program: string; date: string }
const programs = PROGRAM_ENROLLMENT_FIELDS.find((field) => field.field === 'cmps_program')?.options || []
const id = (value: unknown) => String(value || '').replace(/[{}]/g, '').trim().toLowerCase()
export async function loadDivisionClientHistory(clientIds: string[], toExclusive: string, signal: AbortSignal) {
  const enrollments: ImpactHistoryEnrollment[] = [], services: ImpactHistoryService[] = []
  const divisionFilter = programs.map((_program, index) => `cmps_program eq ${125570000 + index}`).join(' or ')
  for (let offset = 0; offset < clientIds.length; offset += 30) {
    const batch = clientIds.slice(offset, offset + 30), allowed = new Set(batch)
    const rows = await readImpactRows('cmps_programenrollment1s', { '$select': 'cmps_programenrollment1id,_cmps_clientid_value,cmps_program,cmps_servicestartdate,cmps_serviceenddate,cmps_isarchived', '$filter': excludeArchived(`(${batch.map((value) => `_cmps_clientid_value eq ${value}`).join(' or ')}) and (${divisionFilter})`) }, signal)
    enrollments.push(...rows.filter((row) => allowed.has(id(row._cmps_clientid_value)) && Number(row.cmps_isarchived) !== 125570000).map((row) => ({ id: id(row.cmps_programenrollment1id), clientId: id(row._cmps_clientid_value), program: programs[Number(row.cmps_program) - 125570000] || String(row['cmps_program@OData.Community.Display.V1.FormattedValue'] || row.cmps_program || ''), start: String(row.cmps_servicestartdate || '').slice(0, 10), end: String(row.cmps_serviceenddate || '').slice(0, 10) })).filter((row) => programs.includes(row.program) && row.id))
  }
  const unique = [...new Map(enrollments.map((row) => [row.id, row])).values()], byId = new Map(unique.map((row) => [row.id, row]))
  // Complete service history for served clients across the division, not just the selected programs.
  for (let offset = 0; offset < unique.length; offset += 30) {
    const batch = unique.slice(offset, offset + 30)
    const rows = await readImpactRows('cmps_serviceses', { '$select': 'cmps_servicesid,_cmps_programenrollment_value,cmps_dateofservice,cmps_isarchived', '$filter': excludeArchived(`(${batch.map((row) => `_cmps_programenrollment_value eq ${row.id}`).join(' or ')}) and cmps_dateofservice lt ${toExclusive}`) }, signal)
    for (const row of rows) {
      const enrollment = byId.get(id(row._cmps_programenrollment_value)), date = String(row.cmps_dateofservice || '').slice(0, 10)
      if (enrollment && date && date < toExclusive && Number(row.cmps_isarchived) !== 125570000) services.push({ clientId: enrollment.clientId, program: enrollment.program, date })
    }
  }
  return { enrollments: unique, services }
}
