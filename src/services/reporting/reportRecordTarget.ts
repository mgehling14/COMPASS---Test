const knownTypes: Record<string, string> = {
  bedenrollmentid: 'BedEnrollment', headclientid: 'Client_Profile', householdid: 'Household',
  clientid: 'Client_Profile', clientprofileid: 'Client_Profile', clientguid: 'Client_Profile', clientrecordid: 'Client_Profile',
  enrollmentid: 'ProgramEnrollment', enrollmentguid: 'ProgramEnrollment', enrollmentrecordid: 'ProgramEnrollment', perecid: 'ProgramEnrollment', perecordid: 'ProgramEnrollment',
  servicerecordid: 'Services', svcsrecordid: 'Services', serviceid: 'Services', eventid: 'Event', vocaid: 'VOCAForm', screeningid: 'ShelterScreening',
}
const guid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i
const sources = new Set(['Client_Profile', 'ProgramEnrollment', 'Services', 'BedEnrollment', 'Helpline', 'Event', 'VOCAForm', 'ShelterScreening', 'Household'])

export function reportRecordTarget(field: string, value: unknown, recordSources?: Record<string, string>) {
  const id = String(value ?? '').toLowerCase()
  if (!guid.test(id)) return undefined
  const source = recordSources?.[id] ?? knownTypes[field.toLowerCase().replaceAll('_', '')]
  return sources.has(source) ? { id, source } : undefined
}
