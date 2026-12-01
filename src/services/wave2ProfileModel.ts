import { PROFILE_SOURCES } from './wave2ProfileSources'
import { EXISTING_PROFILE_CHOICES, EXISTING_STATE_OPTIONS } from './wave2ExistingProfileChoices'
import type { Wave2Program, PreviewMode } from './wave2PreviewModel'

export type ProfileValues = Record<string, string | string[]>
export type ProfileField = { key: string; label: string; source: string; section: string; input: 'text' | 'email' | 'tel' | 'date' | 'select' | 'radio' | 'checks' | 'textarea' | 'password'; programs: readonly Wave2Program[]; options?: readonly string[]; required?: readonly Wave2Program[]; when?: (v: ProfileValues) => boolean; note?: string; provisional?: boolean; disabled?: boolean }
export const ALL_PROFILE_PROGRAMS: Wave2Program[] = ['cap', 'ato', 'workforce', 'ged', 'financial-wellness']
const coreRequired: Wave2Program[] = ['cap', 'workforce', 'ged', 'financial-wellness']
const legacyMissingResponses = ["Client Doesn't Know", 'Client Refused', 'Data not collected']
// Retain recognition of historic values without rewriting any reported answers.
export const MISSING_RESPONSES = ['Unknown/Not Reported', ...legacyMissingResponses]
export const SSN_KNOWN_OPTIONS = ['Full SSN', 'Approximate or partial SSN reported', 'Unknown/Not Reported']
export const DOB_KNOWN_OPTIONS = EXISTING_PROFILE_CHOICES.cmps_dateofbirthknown
const yesNo = ['Yes', 'No']
export const EDUCATION_OPTIONS = ['No schooling completed', 'Nursery school (pre-school)', 'Grades 0 - 8', 'Grades 9 - 12 / no diploma', 'Regular high school diploma', 'GED or alternative credential', 'Some college credit, no degree', 'Vocational or trade school certification', 'Associates degree', 'Bachelors degree', 'Masters degree', 'Professional degree beyond bachelors degree', 'Doctorate degree', 'Certificate of Advanced Learning', 'Skilled Artisan', ...legacyMissingResponses]
export const ATO_REPORTING_OPTIONS = [
  'You are 16 or older and have earned income (regardless of who you are living with), you are considered your own household.',
  'You are 16 or older, do not have earned income and are living with parents/guardians or other working adults.',
]
export const INDUSTRY_OPTIONS = ['Architecture and Engineering', 'Arts, Design, Entertainment, Sports, and Media', 'Building and Grounds Cleaning and Maintenance', 'Business and Financial Operations', 'Community and Social Services', 'Computer and Mathematical', 'Construction and Extraction', 'Customer Service', 'Education, Training and Library', 'Farming, Fishing and Forestry', 'Finance and Accounting', 'Food Preparation and Serving Related', 'Government', 'Healthcare Practitioners and Technical', 'Healthcare Support', 'Hotel/Hospitality', 'Legal', 'Life, Physical and Social Sciences', 'Management', 'Office and Administrative Support', 'Personal Care and Service', 'Production and Operating Workers', 'Protective Service', 'Sales and Related', 'Supervisors of Installation, Maintenance and Repair', 'Technology', 'Transportation and Material Moving']
const sourceProgram: Record<string, Wave2Program> = { CAP: 'cap', ATO: 'ato', Workforce: 'workforce', GED: 'ged', 'Financial Wellness': 'financial-wellness' }
export const profileText = (v: ProfileValues, key: string) => typeof v[key] === 'string' ? v[key] as string : ''
export const profileList = (v: ProfileValues, key: string) => Array.isArray(v[key]) ? v[key] as string[] : []
function f(source: string, key: string, label: string, section: string, input: ProfileField['input'] = 'text', extra: Partial<ProfileField> = {}): ProfileField {
  const metadata = PROFILE_SOURCES.find(s => s.id === source)
  return { source, key, label, section, input, programs: metadata?.programs.map(p => sourceProgram[p]) || ALL_PROFILE_PROGRAMS, provisional: metadata?.basis.startsWith('Inferred') || false, ...extra }
}
function address(source: string, prefix: string, label: string, section: string, programs: readonly Wave2Program[], when?: ProfileField['when']): ProfileField[] {
  return [f(source, prefix + 'Line1', label + ' line 1', section, 'text', { programs, when }), f(source, prefix + 'Line2', label + ' line 2', section, 'text', { programs, when }), f(source, prefix + 'City', label + ' city', section, 'text', { programs, when }), f(source, prefix + 'State', label + ' state', section, 'select', { programs, when, options: EXISTING_STATE_OPTIONS }), f(source, prefix + 'County', label + ' county', section, 'text', { programs, when }), f(source, prefix + 'Zip', label + ' ZIP', section, 'text', { programs, when })]
}
const workforce = ['workforce'] as const
const cap = ['cap'] as const
const educationPrograms = ['ato', 'ged', 'workforce'] as const
const isYes = (key: string) => (v: ProfileValues) => profileText(v, key) === 'Yes'
export const PROFILE_FIELDS: ProfileField[] = [
  f('COMPASS:cmps_namedataquality', 'nameQuality', 'Name data quality', 'Identity', 'radio', { options: EXISTING_PROFILE_CHOICES.cmps_namedataquality, required: ALL_PROFILE_PROGRAMS }),
  f('5384', 'firstName', 'First name', 'Identity'), f('5384', 'middleName', 'Middle name', 'Identity'), f('5384', 'lastName', 'Last name', 'Identity'),
  f('5385', 'preferredFirst', 'Preferred first name', 'Identity'), f('5385', 'preferredMiddle', 'Preferred middle name', 'Identity'), f('5385', 'preferredLast', 'Preferred last name', 'Identity'),
  f('5403', 'ssnKnown', 'SSN Known?', 'Identity', 'radio', { options: SSN_KNOWN_OPTIONS, required: ALL_PROFILE_PROGRAMS }),
  f('5386', 'ssn', 'Social Security Number', 'Identity', 'password', { when: v => ['Full SSN', 'Approximate or partial SSN reported'].includes(profileText(v, 'ssnKnown')), note: 'Full SSN requires nine digits. Partial reporting never requires a full SSN; hidden values are retained only in this draft.' }),
  f('5404', 'dobKnown', 'DOB Known?', 'Identity', 'radio', { options: DOB_KNOWN_OPTIONS, required: ALL_PROFILE_PROGRAMS }),
  f('5387', 'birthDate', 'Date of birth', 'Identity', 'date', { when: v => ['Full DOB', 'Approximate or Partial DOB Reported'].includes(profileText(v, 'dobKnown')) }),
  f('5387', 'birthYear', 'Birth year (approximate)', 'Identity', 'text', { when: v => profileText(v, 'dobKnown') === 'Approximate or Partial DOB Reported', note: 'Year-only precision is kept separately. No January 1 proxy date is invented.', provisional: true }),
  f('5389', 'homePhone', 'Home phone', 'Contact', 'tel'), f('5388', 'email', 'Email', 'Contact', 'email'), f('5390', 'cellPhone', 'Cell phone', 'Contact', 'tel'),
  f('COMPASS:cmps_bestdaystocontact', 'contactDays', 'Best days to contact', 'Contact', 'checks', { options: EXISTING_PROFILE_CHOICES.cmps_bestdaystocontact }),
  f('COMPASS:cmps_besttimestocontact', 'contactTimes', 'Best times to contact', 'Contact', 'checks', { options: EXISTING_PROFILE_CHOICES.cmps_besttimestocontact }),
  f('5391', 'workPhone', 'Work phone', 'Contact', 'tel'),
  f('7613', 'contactAllowed', 'OK to contact?', 'Contact', 'radio', { options: yesNo, note: 'Optional: preferred-contact requiredness is not approved.' }),
  f('7614', 'contactMethods', 'Preferred contact method', 'Contact', 'checks', { options: ['Email', 'Home Phone (Call)', 'Work Phone (Call)', 'Work Phone (Text)', 'Cell Phone (Call)', 'Cell Phone (Text)'], when: isYes('contactAllowed') }),
  f('5402', 'residency', 'Residency status', 'Background', 'radio', { programs: ['cap', 'ato', 'workforce', 'ged'], required: ['cap', 'workforce'], options: ['U.S. Citizen', 'Legal Resident', 'Legal Alien', 'Immigrant', 'Refugee', 'Asylum Seeker', 'Unknown/Not Reported'], note: 'Required in CAP/Workforce; optional in ATO/GED. Workforce and GED scope comes from narration despite missing flags.' }),
  f('dbo:uscis_nbr', 'uscisNumber', 'USCIS number', 'Background', 'text', { programs: ['cap', 'workforce'], when: v => !!profileText(v, 'residency') && !['U.S. Citizen', 'Unknown/Not Reported'].includes(profileText(v, 'residency')), note: 'Optional for CAP and Workforce for the listed non-citizen answers. Source field ID still needs confirmation.', provisional: true }),
  f('5398', 'language', 'Preferred language', 'Background', 'radio', { required: cap, options: EXISTING_PROFILE_CHOICES.cmps_primarylanguage }),
  f('5400', 'maritalStatus', 'Marital status (reported)', 'Background', 'text', { note: 'Meeting confirmed a dropdown. Its choices are still needed; reported text is temporary.', provisional: true }),
  f('5399', 'leafEmployee', 'Are you and/or a family member an ANL employee?', 'Background', 'radio', { options: ['No, neither I nor anyone in my family is a Leaf employee', 'Yes, I am a Leaf employee', 'Yes, someone in my family is a Leaf employee', 'Yes, both myself and someone in my family is a Leaf employee'], provisional: true }),
  f('5401', 'familyEmployeeName', 'Name of family member', 'Background', 'text', { when: v => profileText(v, 'leafEmployee').startsWith('Yes') && profileText(v, 'leafEmployee').includes('family') }),
  f('5395', 'insurance', 'Type of insurance', 'Background', 'checks', { programs: ['cap', 'ato', 'ged'], required: cap, options: ['AHCCCS'], note: 'Checkbox selection confirmed. Only AHCCCS was named; the complete insurance list is still needed. Use reported insurance below for other coverage or an unknown answer.', provisional: true }),
  f('5395', 'insuranceReported', 'Other reported insurance or unknown answer', 'Background', 'text', { programs: ['cap', 'ato', 'ged'], note: 'Temporary reported text, not an approved insurance choice. CAP needs a selection or reported answer.', provisional: true }),
  f('8345', 'ahcccs', 'AHCCCS ID', 'Background', 'text', { when: v => profileList(v, 'insurance').includes('AHCCCS') }),
  f('5405', 'foodBenefits', 'Do you receive SNAP or TANF?', 'Background', 'radio', { options: yesNo }),
  f('5406', 'snapCase', 'Food Stamps (SNAP) case number', 'Background', 'text', { when: isYes('foodBenefits'), note: 'Identifier kept as text to preserve leading zeros.', provisional: true }),
  f('5396', 'birthPlace', 'Place of birth (reported)', 'Background', 'text'),
  ...address('5431', 'address', 'Current address', 'Address', ALL_PROFILE_PROGRAMS).map(field => ({ ...field, required: ['addressCity', 'addressState', 'addressZip'].includes(field.key) ? ALL_PROFILE_PROGRAMS : undefined })),
  f('5432', 'countyDate', 'Date in county', 'Address', 'date', { required: cap }),
  f('7626', 'facility', 'Facility name', 'Address'),
  f('7627', 'mailingSame', 'Is the mailing address the same as the current address?', 'Address', 'radio', { options: yesNo }),
  ...address('7628', 'mailing', 'Mailing address', 'Address', workforce, v => profileText(v, 'mailingSame') === 'No'),
  f('7629', 'mailFacility', 'Mailing facility name', 'Address', 'text', { when: v => profileText(v, 'mailingSame') === 'No', provisional: true }),
  ...address('9763', 'permanent', 'Last permanent address', 'Housing history', workforce),
  f('5429', 'homebound', 'Are you homebound?', 'Demographics', 'radio', { options: yesNo }),
  f('5423', 'immigrantFarmWorker', 'Are you an immigrant farm worker?', 'Demographics', 'radio', { options: yesNo }),
  f('5424', 'seasonalFarmWorker', 'Are you a seasonal farm worker?', 'Demographics', 'radio', { options: yesNo }),
  f('5430', 'disability', 'Disability?', 'Demographics', 'radio', { required: ALL_PROFILE_PROGRAMS, options: ['Yes', 'No', 'Unknown/Not Reported'] }),
  f('8344', 'disabilityType', 'Type of disability', 'Demographics', 'checks', { programs: ALL_PROFILE_PROGRAMS, when: isYes('disability'), options: EXISTING_PROFILE_CHOICES.cmps_disability, note: 'Optional when disability is Yes, for every program. Uses existing COMPASS choices.', provisional: false }),
  f('5425', 'race', 'Race (up to five)', 'Demographics', 'checks', { required: coreRequired, options: EXISTING_PROFILE_CHOICES.cmps_race }),
  f('5427', 'ethnicity', 'Ethnicity', 'Demographics', 'select', { required: coreRequired, options: EXISTING_PROFILE_CHOICES.cmps_ethnicity, provisional: false }),
  f('5413', 'gender', 'Current gender', 'Demographics', 'radio', { required: coreRequired, options: EXISTING_PROFILE_CHOICES.cmps_gender }),
  f('5417', 'lgbtq', 'Is the client in the LGBTQ+ community?', 'Demographics', 'radio', { required: coreRequired, options: ['Yes', 'No', 'Unknown/Not Reported'] }),
  f('5419', 'military', 'Are you a U.S. military veteran and/or active military?', 'Military', 'select', { required: coreRequired, options: EXISTING_PROFILE_CHOICES.cmps_areyouausmilitaryveteran, provisional: false }),
  f('7988', 'atoReporting', 'Check 1 that applies', 'Education', 'select', { required: ['ato'], options: ATO_REPORTING_OPTIONS, note: 'Distinct from Client Type. Shared source choices are visible at CAP 14:35; ATO-specific vocabulary approval remains pending. No eligibility is inferred.', provisional: true }),
  f('5418', 'studentStatus', 'Student status (reported)', 'Education', 'text', { required: ['ato'], note: 'Meeting confirmed a required dropdown, but the complete choices are still needed. Reported text is temporary.', provisional: true }),
  f('5420', 'education', 'Education level', 'Education', 'select', { programs: educationPrograms, required: ['ato', 'workforce'], options: EDUCATION_OPTIONS, note: 'GED optional; Workforce scope/requiredness comes from narration. Observed GED dropdown choices retained.', provisional: true }),
  f('5811', 'workingSchool', 'Is this person working and/or in school?', 'Education', 'radio', { programs: ['ato', 'workforce'], required: ['ato'], options: yesNo }),
  f('9782', 'attendanceMode', 'Do you attend school online or in-person?', 'Education', 'radio', { options: ['Online', 'In-person'], note: 'Optional. No additional school fields are hidden based on this answer; the source did not prove that condition.' }),
  f('7982', 'highSchool', 'High school attended / attending', 'Education'), f('7983', 'college', 'College attended / attending / planning', 'Education'), f('9780', 'otherSchool', 'Preschool, elementary or middle school', 'Education'),
  f('7986', 'highSchoolGraduation', 'High school expected graduation date', 'Education', 'date'), f('7984', 'major', 'Current / future major', 'Education'), f('7985', 'collegeGraduation', 'College expected graduation date', 'Education', 'date'), f('7987', 'studyAbroad', 'Study abroad location', 'Education'), f('9783', 'schedule', 'Class schedule', 'Education', 'textarea'), f('9785', 'schoolGuardian', 'Parent / guardian on file at school', 'Education'), f('9784', 'schoolPhone', 'School contact phone', 'Education', 'tel'),
  f('9781', 'schoolLine1', 'School address line 1', 'Education'), f('9781', 'schoolLine2', 'School address line 2', 'Education'),
  ...[1, 2, 3].flatMap((n, i) => [f(String(7655 + i), `emergency${n}Name`, `Emergency contact ${n} name`, 'Emergency contacts'), f(String(7658 + i), `emergency${n}Phone`, `Emergency contact ${n} phone`, 'Emergency contacts', 'tel'), f(String(7661 + i), `emergency${n}Relationship`, `Emergency contact ${n} relationship (reported)`, 'Emergency contacts', 'text', { note: 'Optional; relationship vocabulary/compound metadata remains provisional.', provisional: true })]),
  f('7191', 'banked', 'Are you currently banked?', 'Banking', 'radio', { options: yesNo, note: 'Optional: no new universal banking requirement.' }),
  f('7192', 'accounts', 'Type of banking accounts', 'Banking', 'checks', { options: ['Checking', 'Savings', 'Certificate of Deposit (CD)', 'Money Market Account (MMA)', 'Other Investment Account', 'None', 'Other'], when: isYes('banked'), note: 'Optional observed choices; continued collection needs owner confirmation.', provisional: true }),
  f('7193', 'banks', 'Where do you do banking? (reported)', 'Banking', 'textarea', { when: isYes('banked'), note: 'Optional provisional verbatim institutions; final bank list/retention not approved.', provisional: true }),
  f('7640', 'felony', 'Were you ever convicted of a felony?', 'Justice screening', 'radio', { required: workforce, options: yesNo }),
  f('9766', 'misdemeanor', 'Were you ever convicted of a misdemeanor?', 'Justice screening', 'radio', { required: workforce, options: yesNo }),
  f('7641', 'convictions', 'Type of convictions (reported)', 'Justice screening', 'textarea', { when: v => profileText(v, 'felony') === 'Yes' || profileText(v, 'misdemeanor') === 'Yes', note: 'Optional; exact multi-select vocabulary pending. Verbatim preview only.', provisional: true }),
  f('9767', 'warrants', 'Current / active warrants?', 'Justice screening', 'radio', { options: ['Yes', 'No', 'Unsure'] }),
  f('9768', 'protection', 'Order of protection against you or someone else?', 'Justice screening', 'radio', { options: yesNo }),
  f('7686', 'reentry', 'Re-entry client?', 'Justice screening', 'radio', { options: yesNo }),
  f('7642', 'releaseDate', 'Date of release', 'Justice screening', 'date', { when: isYes('reentry'), required: workforce }),
  f('7643', 'adcNumber', 'Arizona Department of Corrections number', 'Justice screening', 'text', { when: isYes('reentry') }), f('7758', 'bopNumber', 'Bureau of Prisons number', 'Justice screening', 'text', { when: isYes('reentry') }), f('7759', 'mcsoNumber', 'Maricopa County Sheriff number', 'Justice screening', 'text', { when: isYes('reentry') }),
  f('7644', 'probation', 'Currently on probation?', 'Justice screening', 'radio', { options: yesNo }),
  f('7687', 'lifetimeProbation', 'Lifetime probation?', 'Justice screening', 'radio', { when: isYes('probation'), options: yesNo, required: workforce }),
  f('7645', 'probationEnd', 'Probation end date', 'Justice screening', 'date', { when: v => profileText(v, 'probation') === 'Yes' && profileText(v, 'lifetimeProbation') === 'No', required: workforce }),
  f('7646', 'probationOfficer', 'Probation officer name', 'Justice screening', 'text', { when: isYes('probation') }), f('7647', 'probationPhone', 'Probation officer phone', 'Justice screening', 'tel', { when: isYes('probation') }),
  f('7648', 'parole', 'Currently on parole?', 'Justice screening', 'radio', { options: yesNo }),
  f('7649', 'paroleEnd', 'Parole end date', 'Justice screening', 'date', { when: isYes('parole'), required: workforce }),
  f('7650', 'paroleOfficer', 'Parole officer name', 'Justice screening', 'text', { when: isYes('parole') }), f('7651', 'parolePhone', 'Parole officer phone', 'Justice screening', 'tel', { when: isYes('parole') }),
  f('7666', 'experience', 'Experience and training', 'Industry snapshot', 'checks', { options: INDUSTRY_OPTIONS, note: 'Optional for now. The meeting proposed moving both experience/training and job preferences to Job Match (prompt 27), pending program confirmation.', provisional: true }),
  f('7667', 'jobPreferences', 'Job preferences', 'Industry snapshot', 'checks', { options: INDUSTRY_OPTIONS, provisional: true, note: 'Proposed move to Job Match; no relocation is applied until program confirmation.' }),
]
export const UNCONFIRMED_WORKFORCE_FIELDS = ['7618', '7630', '7631', '7632', '7633', '7685', '7635', '7636', '7637', '7638', '9765', '9764']
export function visibleProfileFields(program: Wave2Program, values: ProfileValues) { return PROFILE_FIELDS.filter(f => f.programs.includes(program) && (!f.when || f.when(values))) }
export function requiredProfileField(field: ProfileField, program: Wave2Program, values: ProfileValues) {
  if (field.disabled || !field.programs.includes(program) || field.when && !field.when(values)) return false
  if (field.key === 'insurance' && program === 'cap') return !profileText(values, 'insuranceReported').trim()
  if (field.key === 'firstName') return profileText(values, 'nameQuality') === 'Full Name Reported'
  if (field.key === 'ssn') return profileText(values, 'ssnKnown') === 'Full SSN'
  if (field.key === 'birthDate') return profileText(values, 'dobKnown') === 'Full DOB'
  return !!field.required?.includes(program)
}
export function multiRacial(values: ProfileValues) {
  const race = profileList(values, 'race').filter(r => !MISSING_RESPONSES.includes(r))
  return race.length ? race.length > 1 ? 'Yes' : 'No' : 'Not calculated'
}
const validDate = (value: string) => { const date = new Date(value + 'T00:00:00Z'); return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value }
export function validateProfile(values: ProfileValues, program: Wave2Program, today = new Date().toISOString().slice(0, 10)) {
  const errors: Record<string, string> = {}
  for (const field of visibleProfileFields(program, values).filter(f => !f.disabled)) {
    const raw = values[field.key], value = profileText(values, field.key).trim(), list = profileList(values, field.key)
    if (requiredProfileField(field, program, values) && !(Array.isArray(raw) ? list.length : value)) errors[field.key] = `${field.label} is required for this context.`
    if (field.input === 'checks' && list.some(choice => !field.options?.includes(choice))) errors[field.key] = 'Choose from the listed preview answers.'
    if (!value) continue
    if (['select', 'radio'].includes(field.input) && !field.options?.includes(value)) errors[field.key] = 'Choose from the listed preview answers.'
    if (field.input === 'date' && !validDate(value)) errors[field.key] = 'Enter a valid calendar date.'
    if (field.input === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) errors[field.key] = 'Enter a valid email address.'
    if (field.input === 'tel' || field.key === 'homePhone') { const digits = value.replace(/(?:ext\.?|x)\s*\d+$/i, '').replace(/\D/g, ''); if (digits.length < 7 || digits.length > 15) errors[field.key] = 'Enter a phone number with 7–15 digits, with an optional extension.' }
    if (field.key.endsWith('Zip') && !/^\d{5}(?:-\d{4})?$/.test(value)) errors[field.key] = 'Enter a five-digit ZIP or ZIP+4.'
    if (field.key.endsWith('State') && !/^[A-Za-z]{2}$/.test(value)) errors[field.key] = 'Use a two-letter state abbreviation.'
    if (value.length > 1000) errors[field.key] = 'Keep this preview value to 1,000 characters.'
  }
  const nameQuality = profileText(values, 'nameQuality')
  if (nameQuality === 'Partial, street name, or code name reported' && !['firstName', 'middleName', 'lastName'].some(k => profileText(values, k).trim())) errors.firstName = 'Enter at least one reported name part, or choose an explicit unknown/anonymous state.'
  const ssn = profileText(values, 'ssn')
  if (profileText(values, 'ssnKnown') === 'Full SSN' && ssn && (!/^[\d\s-]+$/.test(ssn) || ssn.replace(/\D/g, '').length !== 9)) errors.ssn = 'Full SSN requires nine digits; select partial reporting if only part is known.'
  if (profileText(values, 'ssnKnown') === 'Approximate or partial SSN reported' && ssn && (!/^[\dXx*\s-]+$/.test(ssn) || ssn.replace(/\D/g, '').length > 9)) errors.ssn = 'Use reported digits and optional X/* masking; a full SSN is not required.'
  const dobKnown = profileText(values, 'dobKnown'), date = profileText(values, 'birthDate'), year = profileText(values, 'birthYear')
  if (dobKnown === 'Approximate or Partial DOB Reported') {
    if (!date && !year) errors.birthYear = 'Enter a reported approximate date or birth year.'
    if (year && (!/^\d{4}$/.test(year) || Number(year) < 1 || Number(year) > Number(today.slice(0, 4)))) errors.birthYear = 'Enter a valid birth year, not a future year.'
    if (date && year && date.slice(0, 4) !== year) errors.birthYear = 'Birth year and approximate date must agree.'
  }
  if (['Full DOB', 'Approximate or Partial DOB Reported'].includes(dobKnown) && date && date > today) errors.birthDate = 'Date of birth cannot be in the future.'
  const race = profileList(values, 'race')
  if (race.length > 5) errors.race = 'Select at most five race choices.'
  if (race.some(r => MISSING_RESPONSES.includes(r)) && race.length > 1) errors.race = 'A missing-response state must stand alone.'
  if (profileList(values, 'accounts').includes('None') && profileList(values, 'accounts').length > 1 && profileText(values, 'banked') === 'Yes' && program === 'financial-wellness') errors.accounts = 'None cannot be combined with account types.'
  return errors
}
export function blankProfile(): ProfileValues { return { addressState: 'AZ' } }
export function exampleProfile(id = 'sample-alex'): ProfileValues {
  return { nameQuality: 'Full Name Reported', firstName: id === 'sample-jordan' ? 'Jordan' : 'Alex', lastName: id === 'sample-jordan' ? 'Example' : 'Sample', ssnKnown: 'Unknown/Not Reported', dobKnown: 'Full DOB', birthDate: id === 'sample-jordan' ? '1994-09-10' : '1988-06-15', residency: 'U.S. Citizen', language: 'English', insurance: [], insuranceReported: 'Unknown/Not Reported', addressLine1: '100 Example Street', addressLine2: 'Unit Demo', addressCity: 'Mesa', addressState: 'AZ', addressCounty: 'Maricopa', addressZip: '85201', countyDate: '2026-01-01', disability: 'Unknown/Not Reported', race: ['Unknown/Not Reported'], ethnicity: 'Unknown/Not Reported', gender: 'Unknown/Not Reported', lgbtq: 'Unknown/Not Reported', military: 'Unknown/Not Reported', atoReporting: ATO_REPORTING_OPTIONS[0], workingSchool: 'No', studentStatus: 'Not currently a student (reported synthetic example)', education: "Client Doesn't Know", felony: 'No', misdemeanor: 'No' }
}
export type ProfileSession = { selectedId: string; values: Record<string, ProfileValues>; baseline: Record<string, ProfileValues> }
export function createProfileSession(mode: PreviewMode = 'new'): ProfileSession {
  const values = { 'new-profile': blankProfile(), 'sample-alex': exampleProfile(), 'sample-jordan': exampleProfile('sample-jordan') }
  return { selectedId: mode === 'new' ? 'new-profile' : 'sample-alex', values, baseline: structuredClone(values) }
}
export const profileSessionDirty = (session: ProfileSession) => JSON.stringify(session.values) !== JSON.stringify(session.baseline)
export const profileSourceLabel = (id: string) => id.includes(':') ? id : `107:${id}`
