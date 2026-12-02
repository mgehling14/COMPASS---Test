import { readImpactRows } from './impactMetrics'
import { impactPeriodRange, type ImpactPeriod, type ImpactHelplineRecord } from './impactMath'
import { loadServiceDrilldown } from './serviceDrilldown'
import { readSharedCachedImpact } from './impactLoadCache'
import { PROGRAM_ENROLLMENT_FIELDS } from './programEnrollment'
import { HELPLINE_PROGRAM_OPTIONS, HELPLINE_CONTACT_TYPE_OPTIONS } from './helpline'
import { excludeArchived } from './archive'
import { combineImpactCalls, isReachImpactProgram } from './impactCallMath'
import type { ProgramImpactScope } from './programImpact'
import type { DivisionImpactData } from './divisionImpactModel'

const PROGRAMS = PROGRAM_ENROLLMENT_FIELDS.find((field) => field.field === 'cmps_program')?.options || []
const cache = new Map<string, { value: DivisionImpactData; expiresAt: number }>()
const text = (value: unknown) => String(value ?? '').trim()
const id = (value: unknown) => text(value).replace(/[{}]/g, '').toLowerCase()
const label = (row: Record<string, any>, field: string, options: string[]) => {
  const formatted = text(row[`${field}@OData.Community.Display.V1.FormattedValue`]), raw = text(row[field])
  return formatted && !/^\d+$/.test(formatted) ? formatted : /^\d+$/.test(raw) ? options[Number(raw) - 125570000] || raw : raw
}
export async function loadDivisionImpact(scope: ProgramImpactScope, period: ImpactPeriod, signal: AbortSignal): Promise<DivisionImpactData> {
  if (!scope.canViewTeam) throw new Error('Division Impact requires managerial reporting access.')
  const programs = PROGRAMS.filter((program) => scope.authorizedPrograms.some((allowed) => allowed.trim().toLowerCase() === program.toLowerCase()))
  const { from, toExclusive } = impactPeriodRange(period)
  if (!programs.length) return { programs, from, toExclusive, services: [], calls: [] }
  const key = JSON.stringify([programs, from, toExclusive])
  return readSharedCachedImpact(cache, key, signal, async (requestSignal) => {
    const lastDay = new Date(`${toExclusive}T00:00:00Z`); lastDay.setUTCDate(lastDay.getUTCDate() - 1)
    const callPrograms = programs.filter((program) => !isReachImpactProgram(program) && HELPLINE_PROGRAM_OPTIONS.includes(program))
    const [services, helplineRows] = await Promise.all([
      loadServiceDrilldown({ staffName: scope.staffName, canViewTeam: true, programs }, { startDate: from, endDate: lastDay.toISOString().slice(0, 10) }, requestSignal),
      callPrograms.length ? readImpactRows('cmps_helplines', { '$select': 'cmps_helplineid,cmps_recordid,cmps_dateofcontact,cmps_contacttype,cmps_program,_cmps_cpid_value,cmps_isarchived', '$filter': excludeArchived(`(${callPrograms.map((program) => `cmps_program eq ${125570000 + HELPLINE_PROGRAM_OPTIONS.indexOf(program)}`).join(' or ')}) and cmps_dateofcontact ge ${from} and cmps_dateofcontact lt ${toExclusive}`) }, requestSignal) : Promise.resolve([]),
    ])
    const allowedCalls = new Set(callPrograms)
    const calls = helplineRows.filter((row) => Number(row.cmps_isarchived) !== 125570000 && allowedCalls.has(label(row, 'cmps_program', HELPLINE_PROGRAM_OPTIONS)) && text(row.cmps_dateofcontact).slice(0, 10) >= from && text(row.cmps_dateofcontact).slice(0, 10) < toExclusive).map((row): ImpactHelplineRecord => ({ id: id(row.cmps_helplineid), recordId: text(row.cmps_recordid), date: text(row.cmps_dateofcontact).slice(0, 10), contactType: label(row, 'cmps_contacttype', HELPLINE_CONTACT_TYPE_OPTIONS) || 'Not recorded', program: label(row, 'cmps_program', HELPLINE_PROGRAM_OPTIONS), clientId: id(row._cmps_cpid_value) })).filter((row) => row.id)
    return { programs, from, toExclusive, services, calls: combineImpactCalls(services, calls) }
  })
}
