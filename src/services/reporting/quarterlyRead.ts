import { programName } from './quarterlyShared'
import { reportDate, reportDay } from '../desDvReport'
import { loadReportSnapshot } from './reportDataverse'
import type { ReportDateScope, ReportSnapshot } from './reportDataverse'
import type { ReportMappings } from './reportMappings'
import type { QuarterlyFamily, QuarterlyInput, QuarterlyPeriod } from './quarterlyTypes'

type QuarterlyReadPlan = {
  required: Record<string, string[]>
  dateScopes: Record<string, ReportDateScope>
  optionalFields: Record<string, string[]>
}

export function getQuarterlyReadPlan(family: QuarterlyFamily, period: QuarterlyPeriod): QuarterlyReadPlan {
  const through = reportDay(period.end)
  if (through === null) throw new Error('A valid quarter end is required.')
  const toExclusive = reportDate(through + 1)
  const funded = family === 'sage' || family === 'voca'
  const des = family === 'des-dv' || family === 'des-sv'
  const metrics = family === 'program-metrics'
  const required = {
    Client_Profile: ['document_id'],
    ProgramEnrollment: ['RecordID', 'Program', 'ServiceStartDate', 'ProjectType', ...(funded ? ['Funder'] : ['ServiceEndDate', 'EnrollmentStatus'])],
    Services: ['RecordID', 'DateofService', ...(funded ? ['Funder'] : [])],
  } as Record<string, string[]>
  const optionalFields = {
    Client_Profile: ['dob', 'first_name', 'last_name'],
    ProgramEnrollment: ['ClientType', 'ProgramType', ...(!funded ? ['Funder'] : [])],
    Services: ['ServiceCategory', 'Minutes', ...(!funded ? ['Funder'] : [])],
  } as Record<string, string[]>
  // Program Enrollments supply historical eligibility and parent verification
  // even when a Service is dated outside an Enrollment's own dates.
  const dateScopes: Record<string, ReportDateScope> = {
    Services: {
      startField: 'DateofService', toExclusive,
      ...(family === 'des-sv' ? {} : { from: funded ? period.start : period.yearStart }),
    },
  }

  if (des) {
    optionalFields.Client_Profile.push('race', 'multi_race_ind', 'ethnicity', 'gender', 'disability', 'PrimaryLanguage', 'mil_veteran')
    optionalFields.ProgramEnrollment.push('VictimType', 'AbuseStatus', 'ClientSpecialClassification', 'RelationshiptoAbuser', 'HowdidSVHelplineCallerhearaboutus', 'DisabilityAccommodationsReceived', 'ReasonTurnedAway')
    optionalFields.Services.push('ServiceOther', 'ServiceCategoryOther', 'AdditionalServiceDetail', 'AdditionalServiceDetailOther')
  }
  if (!metrics) optionalFields.Services.push('Service')

  if (des || metrics) {
    required.Helpline = ['RecordID', 'Program', 'DateOfContact']
    required.Event = ['RecordID', 'Program', 'EventDate']
    optionalFields.Helpline = ['ContactType', 'TimeOfContact', ...(family === 'des-dv' ? ['CallerTurnaway', 'HelplineTurnawayReason', 'HelplineTurnawayReasonOther'] : [])]
    optionalFields.Event = ['TotalAttendance', ...(des ? ['EventCategory', 'EventType', 'NumberOfMaterialsDistributed', 'Funder'] : [])]
    dateScopes.Helpline = { startField: 'DateOfContact', from: period.start, toExclusive }
    dateScopes.Event = { startField: 'EventDate', from: period.start, toExclusive }
  }
  if (family === 'des-dv' || metrics) {
    required.BedEnrollment = ['RecordID', 'CheckInDate', 'CheckOutDate']
    dateScopes.BedEnrollment = { startField: 'CheckInDate', endField: 'CheckOutDate', from: metrics ? period.yearStart : period.start, toExclusive }
  }
  if (family === 'des-dv') {
    required.ShelterScreening = ['RecordID', 'ProgramScreening', 'ScreenDate']
    optionalFields.ShelterScreening = ['PlacedInShelter', 'ShelterTurnawayReason', 'ShelterTurnawayReasonOther']
    dateScopes.ShelterScreening = { startField: 'ScreenDate', from: period.start, toExclusive }
  }
  if (des || metrics) optionalFields.Services.push('MeetingMode')
  if (family === 'des-sv' || metrics) optionalFields.Services.push('Time')

  if (family === 'voca') {
    optionalFields.Client_Profile.push('NameDataQuality')
    optionalFields.ProgramEnrollment.push('ServiceEndDate', 'VictimCompensation')
    optionalFields.Services.push('DirectServiceCategories', 'InformationandReferral', 'EmotionalSupportorSafetyServices', 'PersonalAdvocacyAccompaniment', 'CriminalCivilJusticeAssistance', 'ShelterHousingServices')
    required.VOCAForm = ['RecordID', 'CreationDate']
    optionalFields.VOCAForm = ['VOCAAgeatTimeofVictimization', 'VOCARaceEthnicity', 'VOCAVictimizationType', 'SpecialClassification']
    dateScopes.VOCAForm = { startField: 'CreationDate', toExclusive }
  }

  if (metrics) {
    optionalFields.ProgramEnrollment.push('PetsToShelter', 'NumPets')
    required.Household = ['RecordID']
    required.HouseholdHistory = ['RecordID', 'Status', 'RelationshipToHoH']
  }

  return { required, dateScopes, optionalFields }
}

export function readQuarterlySnapshot(input: Pick<QuarterlyInput, 'family' | 'period'>, mappings: ReportMappings, signal: AbortSignal, progress: (message: string, percent?: number) => void = () => {}): Promise<ReportSnapshot> {
  const { required, dateScopes, optionalFields } = getQuarterlyReadPlan(input.family, input.period)
  return loadReportSnapshot(required, mappings, signal, progress, dateScopes, optionalFields, input.family === 'des-sv' ? label => programName({ Program: label }) === 'REACH Center' : undefined)
}
