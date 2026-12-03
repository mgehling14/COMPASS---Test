import { readImpactRows, loadImpactClientDetails } from './impactMetrics'
import { serviceDrilldownDateBounds, type ServiceDrilldownDateRange } from './serviceDrilldownDates'
import { readSharedCachedImpact } from './impactLoadCache'
import { excludeArchived } from './archive'
import { PROGRAM_ENROLLMENT_FIELDS } from './programEnrollment'
import { SERVICE_CATEGORY_OPTIONS, SERVICE_OPTIONS, SERVICE_ADDITIONAL_DETAIL_CHOICES, FUNDER_OPTIONS, WHERE_DID_YOU_REFER_OPTIONS, MEETING_MODE_OPTIONS } from './services'
import { scopeServiceDrilldown, type ServiceDrilldownRow, type ServiceDrilldownScope } from './serviceDrilldownModel'

const programs = PROGRAM_ENROLLMENT_FIELDS.find((field) => field.field === 'cmps_program')?.options || []
const cache = new Map<string, { value: ServiceDrilldownRow[]; expiresAt: number }>()
const text = (value: unknown) => String(value ?? '').trim()
const id = (value: unknown) => text(value).replace(/[{}]/g, '').toLowerCase()
const date = (value: unknown) => text(value).slice(0, 10)
function label(row: Record<string, any>, field: string, options: string[] = []) {
  const formatted = text(row[`${field}@OData.Community.Display.V1.FormattedValue`])
  if (formatted && !/^\d+$/.test(formatted)) return formatted
  const raw = text(row[field])
  return /^\d+$/.test(raw) ? options[Number(raw) - 125570000] || raw : raw
}
async function readChunks<T>(values: string[], action: (ids: string[]) => Promise<T[]>): Promise<T[]> {
  const chunks: string[][] = []
  for (let index = 0; index < values.length; index += 30) chunks.push(values.slice(index, index + 30))
  const results: T[][] = new Array(chunks.length)
  let cursor = 0
  await Promise.all(Array.from({ length: Math.min(4, chunks.length) }, async () => {
    while (cursor < chunks.length) { const index = cursor++; results[index] = await action(chunks[index]) }
  }))
  return results.flat()
}

export async function loadServiceDrilldown(scope: ServiceDrilldownScope, range: ServiceDrilldownDateRange, signal: AbortSignal): Promise<ServiceDrilldownRow[]> {
  const { from, toExclusive } = serviceDrilldownDateBounds(range)
  const permitted = programs.filter((program) => scope.programs.some((value) => value.trim().toLowerCase() === program.toLowerCase()))
  if (!permitted.length) return Promise.resolve([])
  if (scope.allowedStaff?.length === 0) return []
  if (!scope.canViewTeam && !scope.staffName.trim()) return Promise.reject(new Error('Your COMPASS display name is required to match your service records.'))
  const key = JSON.stringify([scope.staffName.trim().toLowerCase(), scope.canViewTeam, [...permitted].sort(), from, toExclusive, scope.allowedStaff])
  return readSharedCachedImpact(cache, key, signal, async (requestSignal) => {
    // Include ended enrollments: this report is scoped by service date, not active enrollment status.
    const enrollments = await readImpactRows('cmps_programenrollment1s', {
      '$select': 'cmps_programenrollment1id,cmps_recordid,cmps_program,cmps_servicestartdate,cmps_serviceenddate,_cmps_clientid_value,cmps_isarchived',
      '$filter': excludeArchived(`(${permitted.map((program) => `cmps_program eq ${125570000 + programs.indexOf(program)}`).join(' or ')})`),
    }, requestSignal)
    const allowed = new Set(permitted.map((program) => program.toLowerCase()))
    const byEnrollment = new Map(enrollments.filter((row) => Number(row.cmps_isarchived) !== 125570000 && allowed.has(label(row, 'cmps_program', programs).toLowerCase())).map((row) => [id(row.cmps_programenrollment1id), row]))
    const staffFilter = scope.allowedStaff !== undefined ? (scope.allowedStaff.length ? ` and (${scope.allowedStaff.map((name) => `cmps_createdby eq '${name.trim().replaceAll("'", "''")}'`).join(' or ')})` : ' and false') : scope.canViewTeam ? '' : ` and cmps_createdby eq '${scope.staffName.trim().replaceAll("'", "''")}'`
    const services = await readChunks([...byEnrollment.keys()].filter(Boolean), (ids) => readImpactRows('cmps_serviceses', {
      '$select': 'cmps_servicesid,cmps_recordid,cmps_createdby,cmps_dateofservice,cmps_minutes,cmps_servicecategory,cmps_service,cmps_additionalservicedetail,cmps_additionalservicedetailother,cmps_wheredidyourefer,cmps_wheredidyoureferother,cmps_meetingmode,cmps_time,cmps_funder,cmps_servicenotes,_cmps_programenrollment_value,cmps_isarchived',
      '$filter': excludeArchived(`(${ids.map((value) => `_cmps_programenrollment_value eq ${value}`).join(' or ')}) and cmps_dateofservice ge ${from} and cmps_dateofservice lt ${toExclusive}${staffFilter}`),
      '$orderby': 'cmps_dateofservice desc',
    }, requestSignal))
    const rows = scopeServiceDrilldown(services.filter((row) => id(row.cmps_servicesid) && Number(row.cmps_isarchived) !== 125570000 && date(row.cmps_dateofservice) >= from && date(row.cmps_dateofservice) < toExclusive).map((row): ServiceDrilldownRow => {
      const enrollmentId = id(row._cmps_programenrollment_value), enrollment = byEnrollment.get(enrollmentId)
      const detailOptions = SERVICE_ADDITIONAL_DETAIL_CHOICES.reduce<string[]>((result, choice) => { result[choice.value - 125570000] = choice.label; return result }, [])
      const detail = label(row, 'cmps_additionalservicedetail', detailOptions)
      return {
        id: id(row.cmps_servicesid), recordId: text(row.cmps_recordid), staff: text(row.cmps_createdby), date: date(row.cmps_dateofservice),
        category: label(row, 'cmps_servicecategory', SERVICE_CATEGORY_OPTIONS) || 'Uncategorized', service: label(row, 'cmps_service', SERVICE_OPTIONS) || 'Unspecified',
        serviceDetail: detail === 'Other' ? text(row.cmps_additionalservicedetailother) || detail : detail,
        contactMethod: label(row, 'cmps_meetingmode', MEETING_MODE_OPTIONS), serviceTime: text(row.cmps_time),
        referralDestination: label(row, 'cmps_wheredidyourefer', WHERE_DID_YOU_REFER_OPTIONS) === 'Other' ? text(row.cmps_wheredidyoureferother) || 'Other' : label(row, 'cmps_wheredidyourefer', WHERE_DID_YOU_REFER_OPTIONS),
        funder: label(row, 'cmps_funder', FUNDER_OPTIONS), notes: text(row.cmps_servicenotes), minutes: Math.max(0, Number(row.cmps_minutes) || 0),
        enrollmentId, enrollmentRecordId: text(enrollment?.cmps_recordid), clientId: id(enrollment?._cmps_clientid_value), clientRecordId: '', clientName: '', program: label(enrollment || {}, 'cmps_program', programs),
        programStartDate: date(enrollment?.cmps_servicestartdate), programEndDate: date(enrollment?.cmps_serviceenddate),
      }
    }), scope)
    const clients = await loadImpactClientDetails(rows, requestSignal)
    const byClient = new Map(clients.map((row) => [row.id, row]))
    return rows.filter((row) => !byClient.get(row.clientId)?.excludedFromReports).map((row) => ({ ...row, clientRecordId: byClient.get(row.clientId)?.recordId || '', clientName: byClient.get(row.clientId)?.name || '' }))
  })
}
