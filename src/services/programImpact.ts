import { profileIsExcludedFromReports } from './reporting/reportEligibility'
import { readImpactRows } from './impactMetrics'
import { impactPeriodRange, type ImpactPeriod } from './impactMath'
import { readSharedCachedImpact } from './impactLoadCache'
import { loadServiceDrilldown } from './serviceDrilldown'
import { excludeArchived } from './archive'
import { PROGRAM_ENROLLMENT_FIELDS } from './programEnrollment'
import { CLIENT_PROFILE_FIELDS } from './clientProfile'
import { HELPLINE_PROGRAM_OPTIONS, HELPLINE_CONTACT_TYPE_OPTIONS, HELPLINE_CALLOUTCOME_OPTIONS } from './helpline'
import { combineImpactCalls, isReachImpactProgram, REACH_HELPLINE_END, REACH_TRANSITION_START } from './impactCallMath'
import { normalizeImpact, programImpactChoiceLabels, type ProgramImpactData, type ProgramImpactClient, type ProgramImpactBed } from './programImpactModel'

export type ProgramImpactScope = { staffName: string; canViewTeam: boolean; authorizedPrograms: string[]; allowedStaff?: string[] }
const PROGRAMS = PROGRAM_ENROLLMENT_FIELDS.find((field) => field.field === 'cmps_program')?.options || []
const SPECIAL = PROGRAM_ENROLLMENT_FIELDS.find((field) => field.field === 'cmps_clientspecialclassification1')?.options || []
const cache = new Map<string, { value: ProgramImpactData; expiresAt: number }>()
const text = (value: unknown) => String(value ?? '').trim()
const id = (value: unknown) => text(value).replace(/[{}]/g, '').toLowerCase()
const date = (value: unknown) => text(value).slice(0, 10)
const labels = (row: Record<string, any>, field: string, options: string[]) => programImpactChoiceLabels(row[field], row[`${field}@OData.Community.Display.V1.FormattedValue`], options)
const clientOptions = (field: string) => CLIENT_PROFILE_FIELDS.find((entry) => entry.field === field)?.options || []
function localDate(value: Date) { return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}` }
async function readChunks(values: string[], action: (ids: string[]) => Promise<Array<Record<string, any>>>) {
  const chunks: string[][] = [], results: Array<Array<Record<string, any>>> = []
  for (let index = 0; index < values.length; index += 30) chunks.push(values.slice(index, index + 30))
  let cursor = 0
  await Promise.all(Array.from({ length: Math.min(4, chunks.length) }, async () => {
    while (cursor < chunks.length) { const index = cursor++; results[index] = await action(chunks[index]) }
  }))
  return results.flat()
}
export async function loadProgramImpact(scope: ProgramImpactScope, requestedProgram: string, period: ImpactPeriod, signal: AbortSignal): Promise<ProgramImpactData> {
  const program = PROGRAMS.find((option) => normalizeImpact(option) === normalizeImpact(requestedProgram) && scope.authorizedPrograms.some((allowed) => normalizeImpact(allowed) === normalizeImpact(option)))
  if (!program) throw new Error('This program is not available to your role.')
  if (!scope.canViewTeam && !scope.staffName.trim()) throw new Error('Your COMPASS display name is required to scope this report.')
  const { from, toExclusive } = impactPeriodRange(period), today = localDate(new Date())
  const key = JSON.stringify([normalizeImpact(scope.staffName), scope.canViewTeam, program, from, toExclusive, today, scope.allowedStaff])
  return readSharedCachedImpact(cache, key, signal, async (requestSignal) => {
    const end = new Date(`${toExclusive}T00:00:00Z`); end.setUTCDate(end.getUTCDate() - 1)
    const staffFilter = scope.allowedStaff !== undefined ? (scope.allowedStaff.length ? ` and (${scope.allowedStaff.map((name) => `cmps_createdby eq '${name.trim().replaceAll("'", "''")}'`).join(' or ')})` : ' and false') : scope.canViewTeam ? '' : ` and cmps_createdby eq '${scope.staffName.trim().replaceAll("'", "''")}'`
    const callProgram = isReachImpactProgram(program) ? 'SV Helpline' : program
    const callValue = isReachImpactProgram(program) && (from >= REACH_HELPLINE_END || toExclusive <= REACH_TRANSITION_START) ? -1 : HELPLINE_PROGRAM_OPTIONS.indexOf(callProgram)
    const [rawServices, enrollmentRows, callRows] = await Promise.all([
      loadServiceDrilldown({ staffName: scope.staffName, canViewTeam: scope.canViewTeam, allowedStaff: scope.allowedStaff, programs: [program] }, { startDate: from, endDate: end.toISOString().slice(0, 10) }, requestSignal),
      readImpactRows('cmps_programenrollment1s', { '$select': 'cmps_programenrollment1id,cmps_recordid,cmps_program,_cmps_clientid_value,cmps_clientspecialclassification1,cmps_isarchived', '$filter': excludeArchived(`cmps_program eq ${125570000 + PROGRAMS.indexOf(program)}`) }, requestSignal),
      callValue < 0 ? Promise.resolve([]) : readImpactRows('cmps_helplines', { '$select': 'cmps_helplineid,cmps_recordid,cmps_dateofcontact,cmps_contacttype,cmps_calloutcome1,cmps_timeofcontact,cmps_program,_cmps_cpid_value,cmps_createdby,cmps_isarchived', '$filter': excludeArchived(`cmps_program eq ${125570000 + callValue} and cmps_dateofcontact ge ${from} and cmps_dateofcontact lt ${toExclusive}${staffFilter}`) }, requestSignal),
    ])
    const enrollments = enrollmentRows.filter((row) => Number(row.cmps_isarchived) !== 125570000 && labels(row, 'cmps_program', PROGRAMS).some((value) => normalizeImpact(value) === normalizeImpact(program)))
    const byEnrollment = new Map(enrollments.map((row) => [id(row.cmps_programenrollment1id), row]))
    const servedEnrollmentIds = new Set(rawServices.map((row) => row.enrollmentId))
    const servedIds = [...new Set(rawServices.map((row) => row.clientId).filter(Boolean))]
    const profileIds = [...new Set([...servedIds, ...callRows.map((row) => id(row._cmps_cpid_value)).filter(Boolean)])]
    const [clientRows, bedRows] = await Promise.all([
      readChunks(profileIds, (ids) => readImpactRows('cmps_clientprofiles', { '$select': 'cmps_clientprofileid,cmps_recordid,cmps_name,cmps_middlename,cmps_lastname,cmps_excludefromreports,cmps_dateofbirth,cmps_dateofbirthknown,cmps_race,cmps_ethnicity,cmps_gender,cmps_isarchived', '$filter': excludeArchived(ids.map((value) => `cmps_clientprofileid eq ${value}`).join(' or ')) }, requestSignal)),
      Promise.resolve([] as Array<Record<string, any>>),
    ])
    const excluded = new Set(clientRows.filter(profileIsExcludedFromReports).map((row) => id(row.cmps_clientprofileid)))
    const services = rawServices.filter((row) => !excluded.has(row.clientId))
    const clientIds = servedIds.filter((clientId) => !excluded.has(clientId))
    const clientById = new Map(clientRows.filter((row) => Number(row.cmps_isarchived) !== 125570000 && !excluded.has(id(row.cmps_clientprofileid))).map((row) => [id(row.cmps_clientprofileid), row]))
    const fallbackClients = new Map(services.map((row) => [row.clientId, row]))
    const clients = clientIds.map((clientId): ProgramImpactClient => {
      const row = clientById.get(clientId) || {}, fallback = fallbackClients.get(clientId)
      const classifications = enrollments.filter((entry) => id(entry._cmps_clientid_value) === clientId && servedEnrollmentIds.has(id(entry.cmps_programenrollment1id))).flatMap((entry) => labels(entry, 'cmps_clientspecialclassification1', SPECIAL))
      return { id: clientId, recordId: text(row.cmps_recordid) || fallback?.clientRecordId || '', name: [row.cmps_name, row.cmps_middlename, row.cmps_lastname].filter(Boolean).join(' ').trim() || fallback?.clientName || 'Client details unavailable', dob: labels(row, 'cmps_dateofbirthknown', clientOptions('cmps_dateofbirthknown')).includes('Unknown/Not Reported') ? '' : date(row.cmps_dateofbirth), races: labels(row, 'cmps_race', clientOptions('cmps_race')), ethnicity: labels(row, 'cmps_ethnicity', clientOptions('cmps_ethnicity')).join('; '), gender: labels(row, 'cmps_gender', clientOptions('cmps_gender')).join('; '), classifications: [...new Set(classifications)], enrollments: enrollments.filter((entry) => id(entry._cmps_clientid_value) === clientId && servedEnrollmentIds.has(id(entry.cmps_programenrollment1id))).map((entry) => ({ enrollmentId: id(entry.cmps_programenrollment1id), enrollmentRecordId: text(entry.cmps_recordid) })) }
    })
    const ownRow = (row: Record<string, any>) => (scope.allowedStaff === undefined || scope.allowedStaff.some((name) => normalizeImpact(name) === normalizeImpact(text(row.cmps_createdby)))) && (scope.canViewTeam || normalizeImpact(text(row.cmps_createdby)) === normalizeImpact(scope.staffName))
    const beds = bedRows.filter((row) => id(row.cmps_bedenrollmentid) && Number(row.cmps_isarchived) !== 125570000 && byEnrollment.has(id(row._cmps_programenrollment_value)) && ownRow(row)).map((row): ProgramImpactBed => {
      const enrollmentId = id(row._cmps_programenrollment_value), enrollment = byEnrollment.get(enrollmentId)!, clientId = id(enrollment._cmps_clientid_value), person = clientById.get(clientId)
      return { id: id(row.cmps_bedenrollmentid), recordId: text(row.cmps_recordid), enrollmentId, enrollmentRecordId: text(enrollment.cmps_recordid), clientId, clientRecordId: text(person?.cmps_recordid), clientName: [person?.cmps_name, person?.cmps_middlename, person?.cmps_lastname].filter(Boolean).join(' ').trim(), program, checkIn: date(row.cmps_checkindate), checkOut: date(row.cmps_checkoutdate) }
    })
    const calls = callRows.filter((row) => id(row.cmps_helplineid) && !excluded.has(id(row._cmps_cpid_value)) && Number(row.cmps_isarchived) !== 125570000 && ownRow(row) && labels(row, 'cmps_program', HELPLINE_PROGRAM_OPTIONS).includes(callProgram) && date(row.cmps_dateofcontact) >= from && date(row.cmps_dateofcontact) < toExclusive).map((row) => ({ id: id(row.cmps_helplineid), recordId: text(row.cmps_recordid), date: date(row.cmps_dateofcontact), staff: text(row.cmps_createdby), time: text(row.cmps_timeofcontact), outcomes: labels(row, 'cmps_calloutcome1', HELPLINE_CALLOUTCOME_OPTIONS), contactType: labels(row, 'cmps_contacttype', HELPLINE_CONTACT_TYPE_OPTIONS).join('; ') || 'Not recorded', program: callProgram, clientId: id(row._cmps_cpid_value) }))
    return { program, from, toExclusive, today, services, clients, calls: combineImpactCalls(services, calls), beds }
  })
}
