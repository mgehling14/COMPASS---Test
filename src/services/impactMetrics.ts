import { profileIsExcludedFromReports } from './reporting/reportEligibility'
import { getClient } from '@microsoft/power-apps/data'
import { dataSourcesInfo } from '../../.power/schemas/appschemas/dataSourcesInfo'
import { ensureAuthToken, getAuthToken } from './auth'
import { excludeArchived } from './archive'
import { readDataverseRecordPages } from './dataverseRecordPages'
import { readSharedCachedImpact } from './impactLoadCache'
import { impactPeriodRange, summarizeImpact, type ImpactHelplineRecord, type ImpactMetrics, type ImpactPeriod, type ImpactServiceRecord } from './impactMath'
export { impactPeriodRange, summarizeImpact } from './impactMath'
export type { ImpactPeriod, ImpactMetrics, ImpactServiceRecord, ImpactHelplineRecord } from './impactMath'

export type ImpactClientSummary = { id: string; recordId: string; name: string; excludedFromReports?: boolean }
export type ImpactEnrollmentSummary = { id: string; clientId: string; program: string }

const SERVICE_TABLE = 'cmps_serviceses'
const HELPLINE_TABLE = 'cmps_helplines'
const ENROLLMENT_TABLE = 'cmps_programenrollment1s'
const CLIENT_TABLE = 'cmps_clientprofiles'
const client = getClient(dataSourcesInfo as any)
const impactCache = new Map<string, { value: ImpactMetrics; expiresAt: number }>()
const enrollmentLinksCache = new Map<string, { value: ImpactEnrollmentSummary[]; expiresAt: number }>()
const clientDetailsCache = new Map<string, { value: ImpactClientSummary[]; expiresAt: number }>()
const organization = () => String(import.meta.env.VITE_DATAVERSE_ORG_URL || 'https://org1f466e4e.crm.dynamics.com').trim().replace(/\/+$/, '')
const isLocal = () => typeof window !== 'undefined' && ['localhost', '127.0.0.1'].includes(window.location.hostname)
const cleanId = (value: unknown) => String(value || '').replace(/[{}]/g, '').trim().toLowerCase()
const getLabel = (row: Record<string, any>, field: string) => String(row[`${field}@OData.Community.Display.V1.FormattedValue`] ?? row[field] ?? '').trim()


export async function readImpactRows(table: string, query: Record<string, unknown>, signal: AbortSignal) {
  const org = organization(), runtime = !isLocal(), token = runtime ? getAuthToken() : await ensureAuthToken()
  if (!runtime && !token) throw new Error('Dataverse sign-in is required to load My Impact.')
  const rows = await readDataverseRecordPages(org, table, query, runtime, async (parameters, nextUrl) => {
    signal.throwIfAborted()
    if (runtime) {
      const result = await client.executeAsync<any, any>({ connectorOperation: { tableName: 'commondataserviceforapps', operationName: parameters.next ? 'GetNextPageWithOrganization' : 'ListRecordsWithOrganization', parameters: { organization: org, entityName: table, accept: 'application/json', prefer: 'odata.maxpagesize=1000,odata.include-annotations="OData.Community.Display.V1.FormattedValue"', ...parameters, ...(token ? { token } : {}) } } } as any)
      signal.throwIfAborted()
      if (!result?.success) throw new Error(`${table}: ${typeof result?.error === 'string' ? result.error : result?.error?.message || 'Dataverse read failed.'}`)
      return result.data
    }
    const url = new URL(nextUrl || `${org}/api/data/v9.2/${table}`)
    for (const [key, value] of Object.entries(parameters)) if (key.startsWith('$')) url.searchParams.set(key, String(value))
    const response = await fetch(url.href, { signal, credentials: 'include', headers: { Accept: 'application/json', Authorization: `Bearer ${token}`, Prefer: 'odata.maxpagesize=1000,odata.include-annotations="OData.Community.Display.V1.FormattedValue"', 'OData-Version': '4.0', 'OData-MaxVersion': '4.0' } })
    if (!response.ok) throw new Error(`${table}: ${await response.text()}`)
    return response.json()
  })
  signal.throwIfAborted()
  return rows
}

const readRows = readImpactRows

function chunks<T>(values: T[], size = 30) { const result: T[][] = []; for (let i = 0; i < values.length; i += size) result.push(values.slice(i, i + size)); return result }
function idsFilter(field: string, ids: string[]) { return ids.map((id) => `${field} eq ${id}`).join(' or ') }

async function loadStaffImpactUncached(staffName: string, period: ImpactPeriod, signal: AbortSignal): Promise<ImpactMetrics> {
  const staff = staffName.trim()
  if (!staff) throw new Error('Your COMPASS display name is not available, so My Impact cannot match records created by you.')
  const { from, toExclusive } = impactPeriodRange(period)
  const escape = (value: string) => value.replaceAll("'", "''")
  const filters = (dateField: string) => excludeArchived(`cmps_createdby eq '${escape(staff)}' and ${dateField} ge ${from} and ${dateField} lt ${toExclusive}`)
  const [serviceRows, helplineRows] = await Promise.all([
    readRows(SERVICE_TABLE, { '$select': 'cmps_servicesid,cmps_recordid,cmps_dateofservice,cmps_minutes,cmps_servicecategory,cmps_service,cmps_meetingmode,cmps_time,_cmps_programenrollment_value,cmps_createdby,cmps_isarchived', '$filter': filters('cmps_dateofservice'), '$orderby': 'cmps_dateofservice desc' }, signal),
    readRows(HELPLINE_TABLE, { '$select': 'cmps_helplineid,cmps_recordid,cmps_dateofcontact,cmps_contacttype,cmps_program,_cmps_cpid_value,cmps_createdby,cmps_isarchived', '$filter': filters('cmps_dateofcontact'), '$orderby': 'cmps_dateofcontact desc' }, signal),
  ])
  const scopedServices = serviceRows.filter((row) => String(row.cmps_createdby || '').trim().toLocaleLowerCase() === staff.toLocaleLowerCase() && Number(row.cmps_isarchived) !== 125570000)
  const services = scopedServices.map((row): ImpactServiceRecord => {
    const enrollmentId = cleanId(row._cmps_programenrollment_value)
    return { id: cleanId(row.cmps_servicesid), recordId: String(row.cmps_recordid || '').trim(), date: String(row.cmps_dateofservice || '').slice(0, 10), category: getLabel(row, 'cmps_servicecategory') || 'Uncategorized', service: getLabel(row, 'cmps_service') || 'Unspecified', minutes: Math.max(0, Number(row.cmps_minutes) || 0), contactMethod: getLabel(row, 'cmps_meetingmode'), serviceTime: String(row.cmps_time || ''), enrollmentId, clientId: '', clientRecordId: '', clientName: '', program: '' }
  }).filter((row) => row.id)
  const calls = helplineRows.filter((row) => String(row.cmps_createdby || '').trim().toLocaleLowerCase() === staff.toLocaleLowerCase() && Number(row.cmps_isarchived) !== 125570000).map((row): ImpactHelplineRecord => ({ id: cleanId(row.cmps_helplineid), recordId: String(row.cmps_recordid || '').trim(), date: String(row.cmps_dateofcontact || '').slice(0, 10), contactType: getLabel(row, 'cmps_contacttype') || 'Helpline call', program: getLabel(row, 'cmps_program'), clientId: cleanId(row._cmps_cpid_value) })).filter((row) => row.id)
  // Resolve eligibility before publishing any totals, so excluded clients never flash in aggregates.
  const enrollments = await loadImpactEnrollmentDetails(services, signal)
  const byEnrollment = new Map(enrollments.map((row) => [row.id, row]))
  const linked = services.map((row) => { const enrollment = byEnrollment.get(row.enrollmentId); return enrollment ? { ...row, clientId: enrollment.clientId, program: enrollment.program } : row })
  const profiles = await loadImpactClientDetails([...linked, ...calls], signal)
  const excluded = new Set(profiles.filter((row) => row.excludedFromReports).map((row) => row.id))
  return { ...summarizeImpact(linked.filter((row) => !excluded.has(row.clientId)), calls.filter((row) => !excluded.has(row.clientId))), clientsServed: 0, clientCountReady: false, callCountReady: false }
}

export function loadStaffImpact(staffName: string, period: ImpactPeriod, signal: AbortSignal): Promise<ImpactMetrics> {
  const key = `${staffName.trim().toLocaleLowerCase()}|${period}`
  return readSharedCachedImpact(impactCache, key, signal, (requestSignal) => loadStaffImpactUncached(staffName, period, requestSignal))
}

export function loadImpactClientDetails(services: ReadonlyArray<{ clientId: string }>, signal: AbortSignal): Promise<ImpactClientSummary[]> {
  const clientIds = [...new Set(services.map((row) => cleanId(row.clientId)).filter(Boolean))].sort()
  if (!clientIds.length) return Promise.resolve([])
  const key = clientIds.join('|')
  return readSharedCachedImpact(clientDetailsCache, key, signal, async (requestSignal) => {
    const clients = (await Promise.all(chunks(clientIds).map((ids) => readRows(CLIENT_TABLE, { '$select': 'cmps_clientprofileid,cmps_recordid,cmps_name,cmps_middlename,cmps_lastname,cmps_excludefromreports', '$filter': idsFilter('cmps_clientprofileid', ids) }, requestSignal)))).flat()
    return clients.map((row) => ({ id: cleanId(row.cmps_clientprofileid), recordId: String(row.cmps_recordid || '').trim(), name: [row.cmps_name, row.cmps_middlename, row.cmps_lastname].filter(Boolean).join(' ').trim(), excludedFromReports: profileIsExcludedFromReports(row) }))
  })
}

export function loadImpactEnrollmentDetails(services: ImpactServiceRecord[], signal: AbortSignal): Promise<ImpactEnrollmentSummary[]> {
  const enrollmentIds = [...new Set(services.map((row) => cleanId(row.enrollmentId)).filter(Boolean))].sort()
  if (!enrollmentIds.length) return Promise.resolve([])
  const key = enrollmentIds.join('|')
  return readSharedCachedImpact(enrollmentLinksCache, key, signal, async (requestSignal) => {
    const enrollments = (await Promise.all(chunks(enrollmentIds).map((ids) => readRows(ENROLLMENT_TABLE, { '$select': 'cmps_programenrollment1id,cmps_program,_cmps_clientid_value', '$filter': excludeArchived(idsFilter('cmps_programenrollment1id', ids)) }, requestSignal)))).flat()
    return enrollments.map((row) => ({ id: cleanId(row.cmps_programenrollment1id), clientId: cleanId(row._cmps_clientid_value), program: getLabel(row, 'cmps_program') }))
  })
}

/** Warm the default My Impact period and its client/enrollment links after app startup. */
export async function prefetchStaffImpact(staffName: string) {
  if (!staffName.trim()) return
  const signal = new AbortController().signal
  const metrics = await loadStaffImpact(staffName, 'month', signal)
  const enrollments = await loadImpactEnrollmentDetails(metrics.services, signal)
  const enrollmentById = new Map(enrollments.map((row) => [row.id, row]))
  const services = metrics.services.map((row) => {
    const enrollment = enrollmentById.get(row.enrollmentId)
    return enrollment ? { ...row, clientId: enrollment.clientId, program: enrollment.program } : row
  })
  await loadImpactClientDetails(services, signal)
}
