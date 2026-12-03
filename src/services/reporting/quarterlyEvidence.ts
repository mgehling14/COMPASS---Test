import type { QuarterlyDownload, QuarterlyMetric, QuarterlyReportResult, QuarterlySection } from './quarterlyTypes'
import type { ReportRow } from './reportTypes'

type Report = QuarterlyReportResult['quarterly']
type Match = (record: ReportRow) => boolean
const all = 'All programs (distinct)'
const agency = 'Agency total'
const demographics: Record<string, string> = { Race: 'Race', Ethnicity: 'Ethnicity', Gender: 'Gender', Disability: 'Disability', 'Primary language': 'PrimaryLanguage', 'Veteran status': 'VeteranStatus', 'Multiracial identification': 'Multiracial', 'Victimization type': 'Victimization', 'Abuse status': 'AbuseStatus', 'Special classification': 'SpecialClassification', 'Relationship to abuser': 'RelationshipToAbuser', 'Disability accommodations received': 'DisabilityAssistance', 'Referral source': 'ReferralSource' }
const vocaDimensions: Record<string, string> = { 'Age at victimization': 'AgeAtVictimization', 'Race / ethnicity': 'RaceEthnicity', 'Victimization type': 'VictimizationTypes', 'Special classification': 'SpecialClassifications' }
const compensation: Record<string, string> = { Information: 'Provided information on compensation', Qualified: 'Victim qualified for compensation', NotQualified: 'Victim not qualified for compensation', Unknown: 'Unknown compensation status' }
function hasChoice(value: unknown, choice: unknown) {
  return String(value || 'Unknown / not recorded').split('|').some(item => item.trim() === choice)
}

// Resolve only when the user opens a number. Keep the report render independent of evidence volume.
export function sectionEvidence(report: Report, section: QuarterlySection, row: ReportRow, key: string) {
  if (section.drilldown) return section.drilldown(row, key)
  let dataset = '', field = 'Contribution'
  let match: Match = () => true
  const scoped: Match = record => !row.Program || row.Program === all || (record.ReportingProgram ?? record.Program) === row.Program
  switch (section.id) {
    case 'clients-by-program':
      dataset = 'clients'
      field = row.Program === all ? 'ReportContribution' : 'ProgramContribution'
      break
    case 'age':
    case 'demographics':
      dataset = 'clients'
      field = key === 'Clients' ? 'ReportContribution' : 'ProgramContribution'
      match = r => (key === 'Clients' || r.Program === key) && (section.id === 'age' ? r.AgeBand === row.AgeBand : hasChoice(r[demographics[String(row.Demographic)]], row.Value))
      break
    case 'reach-age-reconciliation':
      dataset = 'clients'
      field = 'ReportContribution'
      match = r => row.Group === 'Adult age bands' ? r.AgeGroup === 'Adult' : row.Group === 'Under 18 with date-of-birth age' ? r.AgeGroup === 'Child' && r.AgeAtCount != null : row.Group === 'Unknown age, Enrollment Client Type is Child' ? r.AgeBand === 'Unknown child' : row.Group === 'Unknown age and client type' ? r.AgeGroup === 'Unknown' : true
      break
    case 'service-categories':
    case 'subservices':
      dataset = 'services'
      match = r => r.ServiceCategory === row.ServiceCategory && (!row.Subservice || r.Subservice === row.Subservice)
      if (key === 'Clients') field = (row.Program === all || report.family === 'des-sv' ? '' : 'Program') + (section.id === 'subservices' ? 'Subservice' : 'Category') + 'RecipientContribution'
      if (key === 'Hours') field = 'Hours'
      break
    case 'bednights': dataset = 'beds'; break
    case 'helpline-calls':
      dataset = 'calls'
      match = r => row.Source === 'Historical Helpline records' ? r.SourceType === 'Helpline' : row.Source === 'Phone Service encounters' ? r.SourceType === 'Services' : true
      break
    case 'events':
      dataset = 'events'
      field = key === 'Attendance' ? 'AttendanceContribution' : key === 'Materials' ? 'MaterialsContribution' : field
      break
    case 'turnaways':
      dataset = 'turnaways'
      match = r => r.SourceType === (row.Source === 'Helpline' ? 'Helpline' : 'ShelterScreening') && hasChoice(r.Reason, row.Reason)
      if (report.downloads.find(d => d.id === dataset)?.unavailable) dataset = row.Source === 'Helpline' ? 'helpline-turnaways' : 'screening-turnaways'
      break
    case 'voca-cohort':
    case 'sage-cohort':
      if (key === 'Requesting' || key === 'Receiving') dataset = report.family + '-' + key.toLowerCase() + '-clients'
      else if (key === 'FundingMismatchServices') {
        dataset = report.family + '-receiving-clients'
        match = r => r.FundingMismatch === true
        field = ''
      } else {
        dataset = 'voca-client-status'
        match = r => key === 'Anonymous' ? r.Anonymous === true : key === 'AnonymousUnknown' ? r.Anonymous === null : r.ClientStatus === (key === 'StatusUnknown' ? 'Unknown' : key)
      }
      break
    case 'sage-safety-planning': dataset = 'sage-safety-planning-services'; match = r => r.ClientType === key; break
    case 'sage-counseling': dataset = 'sage-individual-counseling-services'; break
    case 'sage-named-hours':
      dataset = 'sage-classified-service-hours'
      match = r => r.Classification === row.Classification && (key !== 'MissingMinutes' || r.Minutes == null)
      field = key === 'Recipients' ? 'RecipientContribution' : key === 'Minutes' || key === 'Hours' ? key : field
      break
    case 'sage-service-category-hours':
    case 'voca-direct-services':
    case 'voca-funded-service-hours':
      dataset = section.id === 'voca-direct-services' ? 'voca-direct-service-records' : section.id === 'voca-funded-service-hours' ? 'voca-funded-service-time' : 'sage-service-category-time'
      match = r => r.Category === row.Category && r.Classification === row.Classification && (key !== 'MissingMinutes' || r.Minutes == null)
      field = key === 'Recipients' ? 'RecipientContribution' : key === 'Minutes' || key === 'Hours' ? key : field
      break
    case 'voca-demographics':
    case 'voca-victimization':
    case 'voca-special-classifications':
      dataset = 'voca-receiving-demographics'
      match = r => row.Dimension === 'Multiple victimizations' ? r.MultipleVictimizations === true : hasChoice(r[vocaDimensions[String(row.Dimension)]], row.Category)
      break
    case 'voca-compensation': dataset = 'voca-compensation-enrollments'; match = r => r.Metric === compensation[key]; break
    default: return undefined
  }
  const column = section.columns.find(c => c.key === key)?.label || key
  const context = [row.Program, row.Group, row.AgeBand, row.Demographic, row.Value, row.Source, row.Reason, row.ServiceCategory, row.Subservice, row.Dimension, row.Category, row.Classification].filter(Boolean)
  return selectEvidence(report, dataset, [section.title, ...context, column].join(' · '), r => scoped(r) && match(r), field)
}

function selectEvidence(report: Report, dataset: string, title: string, match: Match, field: string): QuarterlyDownload | undefined {
  const source = report.downloads.find(item => item.id === dataset)
  if (!source || source.unavailable) return undefined
  const rows = source.rows.filter(match).map(r => ({ ...r, Contribution: field ? r[field] : 1 }))
  return { ...source, title, rows, description: 'The Contribution column shows how much each record adds to this total. Zero identifies supporting evidence.' }
}

export function metricEvidence(report: Report, metric: QuarterlyMetric) {
  if (!metric.download) return undefined
  if (report.family === 'program-metrics') return report.downloads.find(d => d.id === metric.download)
  let match: Match = () => true
  let field = 'Contribution'
  switch (metric.label) {
    case 'Clients receiving services this quarter': field = 'ReportClientContribution'; break
    case 'Service hours': field = 'Hours'; break
    case 'Case management hours':
    case 'Advocacy hours':
      field = 'Hours'
      match = r => r.Classification + ' hours' === metric.label
      break
    case 'Event attendance': field = 'AttendanceContribution'; break
    case 'Outreach materials distributed': field = 'MaterialsContribution'; break
    case 'New recipients': match = r => r.ClientStatus === 'New'; break
    case 'Continuing recipients': match = r => r.ClientStatus === 'Continuing'; break
    case 'Anonymous recipients': match = r => r.Anonymous === true; break
    case 'Adults receiving safety planning': match = r => r.ClientType === 'Adult'; break
    case 'Children receiving safety planning': match = r => r.ClientType === 'Child'; break
    case 'Received compensation information': match = r => r.Metric === compensation.Information; break
    case 'Classified direct-service records': match = r => r.Category === 'All classified direct services' && r.Classification === 'Total'; break
  }
  return selectEvidence(report, metric.download, metric.label, r => (!r.ReportingProgram || r.ReportingProgram === agency) && match(r), field)
}
