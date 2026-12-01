import { OPERATIONS_AUDIT } from './wave2OperationsSources'
import { EXISTING_HOUSEHOLD_RELATIONSHIPS, EXISTING_STATE_OPTIONS } from './wave2ExistingProfileChoices'
import { SYNTHETIC_CLIENTS, WAVE2_PROGRAMS, type PreviewMode, type Wave2Program } from './wave2PreviewModel'
import type { ProfileValues } from './wave2ProfileModel'

export const OPERATION_FORMS = ['household', 'program-enrollment', 'employment-income', 'income-evidence', 'client-document', 'household-document', 'services'] as const
export type OperationForm = typeof OPERATION_FORMS[number]
export type OperationValues = Record<string, string | string[]>
export type Member = { id: string; person: string; start: string; end: string; relationship?: string; relationshipOther?: string }
export type Evidence = { id: string; contributor: string; source: string; gross: string; frequency: string; start: string; end: string; verification: string; document: string }
export type FixtureDocument = { id: string; name: string; kind: 'Evidence' | 'Signed packet'; bytes: string; replaces?: string; received: string }
export type OperationDraft = { values: OperationValues; members: Member[]; evidence: Evidence[]; documents: FixtureDocument[] }
export type OperationSession = { clientId: string; drafts: Record<string, OperationDraft>; baselines: Record<string, OperationDraft> }
export type Choice = { value: string; label: string; source?: string }
export type OperationField = { key: string; label: string; source: string; section: string; input: 'text' | 'date' | 'number' | 'select' | 'radio' | 'checks' | 'textarea' | 'password' | 'tel' | 'time'; options?: Choice[]; required?: boolean; note?: string; provisional?: boolean; readonly?: boolean }
export const opText = (v: OperationValues, k: string) => typeof v[k] === 'string' ? v[k] as string : ''
export const opList = (v: OperationValues, k: string) => Array.isArray(v[k]) ? v[k] as string[] : []
const choices = (values: readonly string[]): Choice[] => values.map(value => ({ value, label: value }))
const yesNo = ['Yes', 'No']
export const CHILD_AGE_RANGES = ['< 1 yr', '1 - 2 yrs', '3 - 5 yrs', '6 - 9 yrs', '10 - 13 yrs', '14 - 17 yrs']
const utilityStatuses = ['Shut Off', 'Delinquency/Disconnect Notice', 'Payment Current']
const allStates = ['Yes', 'No', 'Unknown', 'Client Refused', 'Data not collected']
const nonresponse = ['Unknown/Not Reported', 'Client Refused', 'Data not collected']
export const INCOME_SOURCES = ['Income from Employment', 'Income from Employment and Other Income Sources', 'Income from Employment, Other Income Sources, and Non-Cash Benefits', 'Income from Employment and Non-Cash Benefits', 'Other Income Source Only', 'Other Income Source and Non-Cash Benefits', 'No Income', 'Non-Cash Benefits Only', 'Unknown/Not Reported']
export const NONCASH_TYPES = ['SNAP', 'WIC', 'LIHEAP', 'Housing Choice Voucher', 'Public Housing', 'Permanent Supportive Housing', 'HUD-VASH', 'Childcare Voucher', 'Affordable Care Act Subsidy', 'Unknown/Not-Reported', 'Other']
export const OTHER_INCOME_TYPES = ['TANF', 'Supplemental Security Income (SSI)', 'Social Security Disability Income (SSDI)', 'VA Service-Connected Disability Compensation', 'VA Non-Service Connected Disability Pension', 'Private Disability Insurance', "Worker's Compensation", 'Retirement Income from Social Security (SSA)', 'Pension', 'Child Support', 'Alimony or Other Spousal Support', 'Unemployment Insurance', 'EITC', 'Unknown/Not-Reported', 'Other']
export const VERIFICATION_METHODS = ['Hard Copy in File', 'Visually Verified', 'Client Statement', 'Call on Contact', 'Other']
export const BUSINESS_ASSETS = ['Building Repair/Upgrades', 'Computer/Printer', 'Equipment/Tools', 'Internet', 'Inventory', 'Office Supplies', 'Phone', 'Vehicle Expense', 'Other Business Expense']
const sourceProgram = (program: Wave2Program) => ({ cap: 'CAP', ato: 'ATO', workforce: 'Workforce', ged: 'GED', 'financial-wellness': 'Financial Wellness' })[program]
export const businessToday = (instant = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Phoenix', year: 'numeric', month: '2-digit', day: '2-digit' }).format(instant)
export const validOperationDate = (value: string) => { const date = new Date(value + 'T00:00:00Z'); return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value }
export const reportableMinutes = (raw: string) => raw.trim() === '' || !Number.isFinite(Number(raw)) || Number(raw) < 0 ? null : Number(raw) < 1 ? 0 : Math.ceil(Number(raw) / 5) * 5
export const annualFrom90Days = (value: string) => value.trim() === '' || !Number.isFinite(Number(value)) || Number(value) < 0 ? null : Number(value) * 4
export function enrollmentFixtures(program: Wave2Program, clientId: string) {
  if (!SYNTHETIC_CLIENTS.some(c => c.id === clientId)) return []
  return [{ id: `episode-${program}-${clientId}-active`, label: 'Active synthetic episode', start: '2026-01-01', end: '' }, { id: `episode-${program}-${clientId}-closed`, label: 'Closed synthetic episode (Jan–Mar 2025)', start: '2025-01-01', end: '2025-03-31' }]
}
export function serviceCategories(program: Wave2Program) {
  return program === 'ato' ? ['Education', 'Business', 'Case Management', 'Referral'] : program === 'financial-wellness' ? ['Case Management', 'Referral'] : program === 'ged' ? ['GED', 'Referral', 'Transportation'] : program === 'workforce' ? ['Case Management', 'Career Advising', 'Referral', 'Support Services', 'Transportation'] : ['Case Management', 'Referral', 'Transportation']
}
export function serviceChoices(program: Wave2Program, category: string): Choice[] {
  if (program === 'ato') {
    const lists: Record<string, string[]> = { Education: ['Bookstore', 'Computer', 'Fees', 'Study Abroad', 'Supplies', 'Tuition', 'Tuition and Fees', 'Other Expenses'], Business: ['Training Courses', 'Location', 'Licensing', 'Other Business Purchases'], 'Case Management': ['Goal Planning', 'General Case Management', 'Program Application', 'Outreach'], Referral: ['Education Related', 'Business'] }
    return (lists[category] || []).map((label, i) => ({ label, value: `ATO:${category}:${i}`, source: 'ATO-R20 (observed; provisional)' }))
  }
  if (program === 'financial-wellness') {
    const list = category === 'Case Management' ? ['Financial Coaching', 'General Case Management', 'Goal Planning', 'Program Application', 'Initial Inquiry', 'Intake'] : category === 'Referral' ? ['Financial Wellness', 'CAP Services (Utilities/Rent/Mortgage)', 'Workforce', 'Education Related'] : []
    return list.map((label, i) => ({ label, value: `FW:${category}:${i}`, source: 'FWV-09/10; observed shared choices, final list pending D5' }))
  }
  const listName = category === 'GED' ? 'GED Category' : category + ' Category'
  return OPERATIONS_AUDIT.filter(a => a.program === sourceProgram(program) && a.picklist === listName && a.answer === 'Keep' && a.id !== 'POL-080').map(a => ({ value: a.id, label: a.id === 'POL-271' ? 'Test Navigation/Prep' : a.choice, source: a.id }))
}
export const serviceLabel = (program: Wave2Program, v: OperationValues) => serviceChoices(program, opText(v, 'category')).find(c => c.value === opText(v, 'service'))?.label || ''
export function capFunderChoices(scope: string): Choice[] {
  const column = scope === 'Utility Assistance' ? 'A' : ['Rent Assistance', 'Mortgage Assistance'].includes(scope) ? 'C' : scope === 'Weatherization Assistance' ? 'E' : ''
  return OPERATIONS_AUDIT.filter(a => a.program === 'CAP' && a.picklist === 'Funders' && a.answer === 'Keep' && !!column && a.source.includes(`Funders!${column}`)).map(a => ({ value: a.id, label: a.choice, source: a.id }))
}
const field = (source: string, key: string, label: string, section: string, input: OperationField['input'] = 'text', extra: Partial<OperationField> = {}): OperationField => ({ source, key, label, section, input, ...extra })
function address(source: string, prefix: string, label: string, section: string, required = false) {
  return ['Line1', 'Line2', 'City', 'State', 'Zip'].map(part => field(source, prefix + part, label + ' ' + ({ Line1: 'line 1', Line2: 'line 2', City: 'city', State: 'state', Zip: 'ZIP' })[part], section, part === 'State' ? 'select' : 'text', { required: required && part !== 'Line2', ...(part === 'State' ? { options: choices(EXISTING_STATE_OPTIONS) } : {}) }))
}
const addressLines = (source: string, prefix: string, label: string, section: string) => address(source, prefix, label, section).filter(f => f.key.endsWith('Line1') || f.key.endsWith('Line2'))
export function operationFields(form: OperationForm, program: Wave2Program, v: OperationValues): OperationField[] {
  const cap = program === 'cap', workforce = program === 'workforce', ato = program === 'ato', fw = program === 'financial-wellness'
  const sel = (source: string, key: string, label: string, section: string, list: readonly string[], extra: Partial<OperationField> = {}) => field(source, key, label, section, 'select', { options: choices(list), ...extra })
  if (form === 'household') {
    const fields = [field('112:5549', 'head', 'Head of household', 'Household', 'select', { options: SYNTHETIC_CLIENTS.map(c => ({ value: c.id, label: c.name })), required: cap, note: 'Selecting a head links that person as a dated member with relationship Self. No new profile is created.' }), sel('112:5550', 'language', 'Primary household language', 'Household', ['English', 'Spanish', ...nonresponse, 'Other'], { provisional: true }), field('112:5552', 'living', 'Current living arrangements', 'Household', 'radio', { options: choices(['Homeless', 'Hotel/Motel', 'Prison/Jail', 'Unknown/Not Reported', 'Other']), provisional: true, note: 'Radio buttons confirmed. Only choices readable in CAP-005115 are offered; use reported details for unlisted answers until the complete list is supplied.' }), field('112:5552', 'livingReported', 'Other or unlisted living arrangement (reported)', 'Household', 'text', { provisional: true }), sel('112:5553', 'housing', 'Housing type', 'Household', ['Rent', 'Own', 'No pay', 'Homeless', 'Hotel/Motel', 'Family/Friends', 'Shelter', 'Incarcerated', 'Transitional', 'Subsidized', 'Unknown/Not Reported', 'Other'], { input: 'radio', provisional: true }), sel('112:5554', 'composition', 'Household includes', 'Household', ['Single Person', 'Two Adults/No Children', 'Single Parent/Male', 'Single Parent/Female', 'Two Parent Household', 'Mixed Adults with Children', 'Grandparent Raising Child(ren)', 'Extended Family (No Children)', 'Extended Family (With Children)', 'Single Person with Dependents (No Children)', 'Mixed Adults with Dependents (No Children)', 'Mixed Adults with Dependents & Children', 'Unknown/Not Reported', 'Other'], { input: 'radio' }), field('112:5551', 'total', 'Total household members', 'Household', 'number', { required: cap, note: 'Defaults to active linked members. Override to include people not yet linked; clear the override to use the linked count.' }), field(workforce ? '112:7668' : 'Preview:membership-child-count', 'children', 'Children in household', 'Household', 'number', { note: 'Defaults to linked children with a full date of birth. Override for additional reported children; unknown birth dates are not classified.' }), ...address('112:5555', 'address', 'Primary residence', 'Residence', cap)]
    if (workforce) fields.push(field('112:7669', 'childAges', 'Child age ranges (select all that apply)', 'Household', 'checks', { options: choices(CHILD_AGE_RANGES), note: 'Optional reported ranges. Choices transcribed from WF-002828-household-children.' }))
    if (cap) {
      fields.push(field('112:5574', 'utilities', 'Utility companies used', 'Utilities', 'checks', { options: choices(['SRP', 'City of Mesa', 'Southwest Gas', 'Other']), required: true }), sel('112:5874', 'release', 'Did you review and sign the utility information release form?', 'Utilities', yesNo, { input: 'radio', required: true }))
      const definitions = [['SRP', 'srp', '5870', '7173', '5569'], ['City of Mesa', 'com', '5871', '7174', '5570'], ['Southwest Gas', 'swg', '5872', '7175', '5571'], ['Other', 'other', '5873', '7176', '5572']]
      for (const [utility, prefix, holder, account, status] of definitions) if (opList(v, 'utilities').includes(utility)) {
        fields.push(field(`112:${holder}`, prefix + 'Holder', utility + ' account holder name', 'Utility accounts'), field(`112:${account}`, prefix + 'Account', utility + ' account number', 'Utility accounts', 'password'), sel(`112:${status}`, prefix + 'Status', utility + ' account status', 'Utility accounts', utilityStatuses, { input: 'radio' }))
        if (utility === 'Other') fields.push(field('112:5573', 'otherUtility', 'Other utility company', 'Utility accounts', 'text', { required: true }), field('112:6005', 'otherFuel', 'Other utility fuel type', 'Utility accounts', 'checks', { options: choices(['Electric', 'Water', 'Gas']) }))
        if (utility === 'City of Mesa') fields.push(field('112:6004', 'comFuel', 'City of Mesa fuel type', 'Utility accounts', 'checks', { options: choices(['Electric', 'Water', 'Gas']) }))
      }
      if (opText(v, 'housing') === 'Other') fields.push(field('Preview:housing-other', 'housingOther', 'Other housing details', 'Residence', 'textarea', { provisional: true }))
      if (opText(v, 'housing') === 'Rent') fields.push(field('112:6006', 'landlord', 'Landlord name', 'Rent'), field('112:6010', 'landlordCompany', 'Landlord company', 'Rent'), ...addressLines('112:6012', 'landlord', 'Landlord address', 'Rent'), field('112:6013', 'landlordPhone', 'Landlord phone', 'Rent', 'tel'), field('112:6014', 'landlordTin', 'Landlord TIN', 'Rent', 'password'))
      if (opText(v, 'housing') === 'Own') fields.push(field('112:6011', 'mortgageCompany', 'Mortgage company', 'Mortgage'), ...addressLines('112:6015', 'mortgage', 'Mortgage company address', 'Mortgage'), field('112:6017', 'mortgagePhone', 'Mortgage company phone', 'Mortgage', 'tel'), field('112:6016', 'mortgageTin', 'Mortgage company TIN', 'Mortgage', 'password'))
    }
    return fields
  }
  if (form === 'program-enrollment') {
    const fields = [sel('Preview:enrollment-scope', 'scope', 'Enrollment for', 'Episode', ['Individual', 'Household'], { input: 'radio', required: true, note: 'Household is available only to the head of an active linked household. This previews ownership; CAP application and award forms remain separate.' }), field('108:5439', 'start', 'Program start date', 'Episode', 'date', { required: true }), field('108:5441', 'program', 'Program', 'Episode', 'text', { readonly: true }), sel('108:5442', 'status', 'Enrollment status', 'Episode', ['Qualified', 'Pending', 'Not Qualified', ...(program === 'ged' ? ['Graduated'] : [])], { required: true, provisional: true }), field('108:5440', 'end', 'Program end date', 'Episode', 'date'), field('108:8167', 'incomeLevel', 'Household reported income level (reported)', 'Episode', 'text', { provisional: true, note: 'Not an automated income determination; requiredness remains unconfirmed.' }), field('108:5443', 'notes', 'Enrollment notes', 'Notes', 'textarea')]
    if (!cap) fields.push(field('108:7197', 'referral', 'Referred by', 'Referral', program === 'ged' ? 'select' : 'text', { required: true, options: program === 'ged' ? OPERATIONS_AUDIT.filter(a => a.program === 'GED' && a.picklist === 'Referral Sources' && a.answer === 'Keep').map(a => ({ value: a.id, label: a.choice })) : undefined, provisional: program !== 'ged', note: program === 'ged' ? 'Only reviewed Keep choices are offered. Unanswered source choices remain under review.' : 'Reported referral source; final program-specific list is not approved.' }), field('108:7195', 'referralDate', 'Referral date', 'Referral', 'date', { required: ato }))
    if (ato || workforce) fields.push(field('108:7597', 'employment', 'Employment at entry (reported)', 'Entry snapshot', 'text', { required: true, provisional: true }))
    if (workforce) fields.push(field('108:7591', 'site', 'Canonical enrollment site', 'Entry snapshot', 'select', { options: choices(['MesaCAN Workforce']), required: true }), field('Preview:entry-meeting-location', 'meetingLocation', 'Actual meeting location (optional)', 'Entry snapshot'), field('108:7594', 'clientStatus', 'Legacy client status (reported)', 'Legacy context', 'text', { provisional: true }), field('108:7595', 'clientStatusDate', 'Legacy client status date', 'Legacy context', 'date'), field('108:7199', 'assignedDate', 'Assigned date (optional)', 'Legacy context', 'date'), field('108:7593', 'caseManager', 'Case manager (synthetic reported name)', 'Legacy context', 'text', { provisional: true }))
    if (fw) fields.push(field('108:7198', 'coach', 'Coach assigned (optional)', 'Assignment'), field('108:7199', 'assignedDate', 'Coach assigned date (optional)', 'Assignment', 'date'), field('108:7196', 'screenedDate', 'Screened by date (optional)', 'Assignment', 'date'))
    if (ato) {
      fields.push(sel('108:7794', 'assetGoal', 'Asset goal', 'ATO track', ['Post-Secondary Education', 'Small Business Development'], { required: true }), field('108:7795', 'accountNumber', 'IDA account number (optional)', 'ATO track', 'password', { note: 'Masked for entry; read-only fixtures cannot reveal the full number. Full-number access policy awaits owner confirmation.' }))
      if (opText(v, 'assetGoal') === 'Small Business Development') fields.push(field('108:8611', 'businessName', 'Business name', 'Business details', 'text', { provisional: true }), field('108:8612', 'established', 'Business established date', 'Business details', 'date', { provisional: true }), ...address('108:8613', 'business', 'Business address', 'Business details'), field('108:8614', 'businessPhase', 'Business phase (reported)', 'Business details', 'text', { provisional: true }), sel('108:8615', 'businessPlan', 'Business plan?', 'Business details', allStates, { provisional: true }), sel('108:8616', 'llc', 'LLC established?', 'Business details', allStates, { provisional: true }))
      if (opText(v, 'assetGoal') === 'Small Business Development' && opText(v, 'llc') === 'Yes') fields.push(field('Preview:llc-details', 'llcDetails', 'LLC details (optional reported information)', 'Business details', 'textarea', { provisional: true }))
    }
    if (opText(v, 'status') === 'Not Qualified') fields.push(field('108:7793', 'turnedAway', 'Reason turned away (entry, 7793)', 'Not qualified', 'text', { required: true, provisional: true, note: workforce ? 'Workforce does not use income disqualification. Final allowed vocabulary needs approval.' : 'Similar legacy labels remain distinct; no physical mapping is inferred.' }))
    if (opText(v, 'end')) fields.push(field('108:7775', 'terminationReason', 'Reason for termination (reported)', 'Closure', 'text', { required: true, provisional: true }), sel('108:8444', 'terminationStatus', 'Termination status', 'Closure', ['Positive', 'Negative', 'Unknown'], { required: true }), field('108:7200', 'endNotes', 'Reason for end date notes', 'Closure', 'textarea'), field('108:7796', 'exitTurnedAway', 'Reason for turned away (exit, 7796)', 'Closure', 'text', { provisional: true, note: 'Separate V2 source field; exact applicability/mapping unresolved. Optional.' }))
    return fields
  }
  if (form === 'employment-income' || form === 'income-evidence') {
    if (form === 'income-evidence') return [sel('Preview:income-context', 'incomeContext', 'Income evidence context', 'Evidence context', ['30-day utility', '90-day weatherization']), field('Preview:income-asof', 'asOf', 'Evidence as-of date', 'Evidence context', 'date')]
    const fields = [field('109:5444', 'employmentType', 'Employment type (reported)', 'Employment', 'text', { provisional: true }), sel('109:5445', 'activeOccupation', 'Active occupation?', 'Employment', allStates), sel('109:5812', 'incomeSource', 'Income source', 'Income', INCOME_SOURCES, { required: !fw }), field('109:5468', 'incomeDate', 'Income date', 'Income', 'date', { required: !fw }), sel('Preview:income-context', 'incomeContext', 'Income reporting context', 'Income', ['30-day utility', '90-day weatherization']), field('109:5470', 'verified', 'Income verified through', 'Income', 'checks', { options: choices(VERIFICATION_METHODS), required: !fw }), sel('109:6619', 'zeroStatement', 'Zero-income statement provided (if age 18+)?', 'Income', allStates)]
    if (opText(v, 'activeOccupation') === 'Yes') fields.push(field('109:5447', 'employer', 'Employer name', 'Employment details'), field('109:5446', 'occupation', 'Occupation', 'Employment details'), field('109:5448', 'supervisor', 'Supervisor name', 'Employment details'), field('109:5449', 'employerPhone', 'Employer phone', 'Employment details', 'tel'), ...address('109:5450', 'employer', 'Employer address', 'Employment details'), sel('109:5453', 'stillEmployed', 'Still employed with this employer?', 'Employment details', allStates), field('109:5451', 'employmentStart', 'Employment start date', 'Employment details', 'date'))
    if (opText(v, 'activeOccupation') === 'Yes' && opText(v, 'stillEmployed') === 'No') fields.push(field('109:5452', 'employmentEnd', 'Employment end date', 'Employment details', 'date'))
    const source = opText(v, 'incomeSource')
    if (source.includes('Employment')) fields.push(field('109:5472', 'employmentAmount', '30-day employment income', 'Income amounts', 'number'))
    if (source.includes('Other Income')) fields.push(field('109:5467', 'otherAmount', '30-day other income', 'Income amounts', 'number'), field('109:5466', 'otherTypes', 'Other income types', 'Income amounts', 'checks', { options: choices(OTHER_INCOME_TYPES) }))
    if (source.includes('Non-Cash')) fields.push(field('109:5463', 'benefitAmount', '30-day benefit income amount', 'Income amounts', 'number', { note: 'Recorded source value only; no assumption that noncash benefits are countable income.' }), field('109:5461', 'noncashTypes', 'Non-cash benefit types', 'Income amounts', 'checks', { options: choices(NONCASH_TYPES) }))
    if (fw) fields.push(field('109:7201', 'hourlyWage', 'Hourly wage (optional)', 'Income amounts', 'number'))
    if (opText(v, 'incomeContext') === '90-day weatherization') fields.push(field('109:5816', 'ninetyDay', 'Reported 90-day income input', 'Weatherization illustration', 'number', { note: 'Source labels this an average; the demonstrated annual display multiplies this entered figure by four. Total-versus-average interpretation and other conversions remain unverified.' }))
    return fields
  }
  if (form === 'client-document' || form === 'household-document') {
    const household = form === 'household-document', prefix = household ? '119:' : '117:'
    const ids = household ? ['5715', '5716', '5725', '5726', '5727'] : ['5659', '5660', '5669', '5670', '5672']
    return [sel('Preview:document-parent-kind', 'parentKind', 'Parent context', 'Document context', household ? ['Household review'] : ['Client', 'Enrollment', 'Application']), field('Preview:document-parent', 'parentId', 'Parent reference', 'Document context', 'select', { required: true, options: [] }), field(prefix + ids[0], 'documentName', 'Document name', 'Document metadata', 'text', { required: true }), field(prefix + ids[1], 'documentType', 'Document type (reported)', 'Document metadata', 'text', { required: true, provisional: true }), field(prefix + ids[2], 'documentDate', 'Document date', 'Document metadata', 'date', { required: true }), field(prefix + ids[3], 'site', 'Document service site', 'Document metadata', 'text', { provisional: true }), field(prefix + ids[4], 'description', 'Document description / notes', 'Document metadata', 'textarea', { provisional: true, note: 'Source calls Notes a file upload; notes are preview text and are distinct from fixture bytes.' }), sel('Preview:checklist-status', 'checklist', 'Evidence checklist status', 'Evidence receipt', ['Required - not received', 'Received', 'Not required', 'Unknown']), sel('Preview:signature-claimed', 'signed', 'Signature completion claimed?', 'Evidence receipt', yesNo, { note: 'Yes alone does not supply a signed packet. A signed-packet fixture must be attached.' })]
  }
  return serviceFields(program, v)
}

export function serviceFields(program: Wave2Program, v: OperationValues): OperationField[] {
  const ato = program === 'ato', ged = program === 'ged', wf = program === 'workforce', cap = program === 'cap'
  const category = opText(v, 'category'), label = serviceLabel(program, v)
  const purchase = ato && ['Education', 'Business'].includes(category)
  const prep = ged && label === 'Test Navigation/Prep', paidGed = ged && ['Books/ Supplies', 'Practice Test', 'Official Test'].includes(label)
  const card = wf && /Card/i.test(label)
  const fields = [field('110:5728', 'episode', 'Linked enrollment', 'Service context', 'select', { options: [], required: true }), field('110:5484', 'site', 'Service site', 'Service context', 'select', { options: choices([WAVE2_PROGRAMS.find(p => p.id === program)!.label]), required: true }), field('110:5487', 'program', 'Program', 'Service context', 'text', { readonly: true }), field('110:5485', 'serviceDate', 'Service date', 'Service context', 'date', { required: true }), field('110:5486', 'time', 'Interaction time of day', 'Service context', 'time'), field('110:7238', 'meetingMode', 'Meeting mode (optional)', 'Service context', 'select', { options: choices(['In person', 'Virtual meeting via Google Meets', 'Virtual meeting via Teams', 'Virtual meeting via Zoom', 'Other virtual meeting', 'By phone', 'By email', 'Documenting Service Only', ...nonresponse]) }), field('Preview:meeting-location', 'meetingLocation', 'Actual meeting location (optional)', 'Service context'), field('110:5494', 'category', 'Service category', 'Service classification', 'select', { required: true, options: choices(serviceCategories(program)), provisional: ato || program === 'financial-wellness' }), field('110:5495', 'service', 'Service provided', 'Service classification', 'select', { required: true, options: serviceChoices(program, category), provisional: ato || program === 'financial-wellness' })]
  if (!prep) {
    const funders = cap ? capFunderChoices(opText(v, 'assistanceType')) : wf ? choices(['Valley of the Sun United Way (synthetic lookup)']) : ato ? choices(['ATO Match Funder (synthetic fixture)']) : choices(['Program funder (synthetic fixture)'])
    if (cap) fields.push(field('Preview:assistance-type', 'assistanceType', 'Assistance context for funder availability', 'Funder context', 'select', { options: choices(['Utility Assistance', 'Rent Assistance', 'Mortgage Assistance', 'Weatherization Assistance']), note: 'Context filters reviewed funders only. A person-level service does not create an award or copy household dollars.' }))
    fields.push(field('110:5496', 'funder', 'Funder', 'Funder context', 'select', { options: funders, required: purchase, provisional: !cap, note: cap ? 'Choices retain their audit source identifiers and assistance-specific disposition.' : 'Synthetic lookup only; no funder record or legacy Funder Enrollment is created.' }))
  }
  if (purchase || card || paidGed) fields.push(field('110:7599', 'cost', 'Service cost', 'Cost / purchase details', 'number', { required: true, note: 'Enter actual documented cost. No default fee, match multiplier or payment is generated.' }))
  if (purchase) fields.push(field('110:7788', 'checkNumber', 'Check number', 'Cost / purchase details', 'text', { required: true }), field('110:7789', 'requestDate', 'Request date', 'Cost / purchase details', 'date', { required: true }))
  if (purchase && category === 'Education') fields.push(field('110:7790', 'institution', 'Institution (reported)', 'Cost / purchase details', 'text', { required: true, provisional: true, note: 'Institution dropdown export is unavailable; reported text is provisional.' }))
  if (purchase && category === 'Business') {
    fields.push(field('110:7791', 'businessAsset', 'Business asset type', 'Cost / purchase details', 'select', { required: true, options: choices(BUSINESS_ASSETS), provisional: true }))
    if (opText(v, 'businessAsset') === 'Other Business Expense') fields.push(field('Preview:business-other-detail', 'otherBusiness', 'Other business expense detail (optional)', 'Cost / purchase details', 'textarea', { provisional: true, note: 'Optional target detail per ATO-R21; not an evidenced new mandatory field.' }))
  }
  if (card) fields.push(field('110:7601', 'cardNumber', 'Card number (optional)', 'Cost / purchase details', 'password'))
  if (paidGed) {
    const official = label === 'Official Test'
    fields.push(field('110:10060', official ? 'officialSubject' : 'subject', official ? 'Other service detail (reported official-test subject)' : 'Test / supplies subject', 'GED test details', official ? 'text' : 'select', { required: true, options: official ? undefined : OPERATIONS_AUDIT.filter(a => a.program === 'GED' && a.picklist === 'GED (Tests) Service Detail' && a.answer === 'Keep').map(a => ({ value: a.id, label: a.choice })), provisional: official, note: official ? 'Official-Test subset is not confirmed. Enter the reported subject for review; no subset or Nonspecific option has been invented.' : 'Five reviewed subjects only. Nonspecific remains historical.' }))
  }
  fields.push(field(ged ? '110:5499' : '110:5497', ged ? 'hours' : 'minutes', ged ? 'Service duration (hours)' : 'Raw service duration (minutes)', 'Time and notes', 'number', { required: true }), field('110:5500', 'notes', 'Service notes', 'Time and notes', 'textarea'), field('Preview:service-outcome', 'outcome', 'Outcome (optional provisional review)', 'Time and notes', 'select', { options: choices(['Successful', 'Unsuccessful', 'Undetermined', 'Unknown', 'Client Refused', 'Data not collected']), provisional: true, note: 'No program-flagged outcome source exists in this inventory. This is review-only target context, not a new backend mapping.' }))
  return fields
}
export function parentChoices(form: OperationForm, program: Wave2Program, clientId: string, kind: string): Choice[] {
  if (!SYNTHETIC_CLIENTS.some(c => c.id === clientId)) return []
  if (form === 'household-document') return [{ value: `household-${clientId}`, label: 'Synthetic household scope review only' }]
  if (kind === 'Enrollment') return enrollmentFixtures(program, clientId).map(e => ({ value: e.id, label: e.label }))
  if (kind === 'Application') return [{ value: `application-${program}-${clientId}`, label: 'Synthetic application context (later form)' }]
  return [{ value: clientId, label: SYNTHETIC_CLIENTS.find(c => c.id === clientId)!.name }]
}
export function operationKey(form: OperationForm, program: Wave2Program, clientId: string) { return form === 'household' ? 'household:shared:demo-household' : `${form}:${['employment-income', 'income-evidence'].includes(form) ? 'shared' : program}:${clientId}` }
export const createOperationSession = (): OperationSession => ({ clientId: 'sample-alex', drafts: {}, baselines: {} })
export const operationSessionDirty = (s: OperationSession) => JSON.stringify(s.drafts) !== JSON.stringify(s.baselines)
export function blankOperation(form: OperationForm, program: Wave2Program): OperationDraft {
  return { values: { program: WAVE2_PROGRAMS.find(p => p.id === program)!.label, ...(form === 'program-enrollment' ? { scope: 'Individual' } : {}), ...(form === 'program-enrollment' && program === 'workforce' ? { site: 'MesaCAN Workforce' } : {}), ...(form === 'services' && program === 'workforce' ? { funder: 'Valley of the Sun United Way (synthetic lookup)' } : {}), ...(form.includes('document') ? { parentKind: form === 'household-document' ? 'Household review' : 'Client' } : {}) }, members: [], evidence: [], documents: [] }
}
export function exampleOperation(form: OperationForm, program: Wave2Program, clientId = 'sample-alex'): OperationDraft {
  const draft = blankOperation(form, program), v = draft.values
  if (form === 'household') {
    Object.assign(v, { head: 'sample-alex', housing: 'Rent', composition: 'Two Adults/No Children', addressLine1: '100 Example Street', addressCity: 'Mesa', addressState: 'AZ', addressZip: '85201', utilities: ['SRP'], release: 'Yes', asOf: businessToday() })
    draft.members = SYNTHETIC_CLIENTS.map((p, i) => ({ id: `member-${i}`, person: p.id, start: '2026-01-01', end: '', relationship: i === 0 ? 'Self' : 'Family/Friend' }))
  } else if (form === 'program-enrollment') Object.assign(v, { start: '2026-01-01', status: 'Qualified', referral: program === 'ged' ? 'POL-366' : 'Synthetic community referral', referralDate: '2025-12-15', employment: 'Reported employed (synthetic)', assetGoal: 'Post-Secondary Education', accountNumber: 'DEMO-IDA-0123' })
  else if (form === 'employment-income' || form === 'income-evidence') {
    if (form === 'employment-income') Object.assign(v, { incomeSource: 'Income from Employment', incomeDate: '2026-11-20', incomeContext: '30-day utility', verified: ['Client Statement'], employmentAmount: '1000' })
    draft.evidence = [{ id: 'evidence-1', contributor: clientId, source: 'Synthetic employer', gross: '1000', frequency: 'Monthly', start: '2026-10-22', end: '2026-11-20', verification: 'Client Statement', document: '' }]
  } else if (form.includes('document')) {
    Object.assign(v, { parentKind: form === 'household-document' ? 'Household review' : 'Client', parentId: form === 'household-document' ? `household-${clientId}` : clientId, documentName: 'Synthetic evidence', documentType: 'Reported evidence (provisional)', documentDate: '2026-11-20', checklist: 'Received', signed: 'No' })
    draft.documents = [{ id: `fixture-${form}-${program}-${clientId}`, name: 'synthetic-evidence.txt', kind: 'Evidence', bytes: 'SYNTHETIC TEST ONLY. Disposable local evidence; no client record or real document.', received: '2026-11-20' }]
  } else {
    const category = program === 'ged' ? 'GED' : 'Case Management'
    const service = serviceChoices(program, category).find(s => /General Case|Test Navigation/.test(s.label)) || serviceChoices(program, category)[0]
    Object.assign(v, { episode: enrollmentFixtures(program, clientId)[0].id, site: WAVE2_PROGRAMS.find(p => p.id === program)!.label, serviceDate: businessToday(), category, service: service?.value || '', minutes: '10', hours: '0.5' })
  }
  return draft
}
export function draftForOperation(s: OperationSession, form: OperationForm, program: Wave2Program, mode: PreviewMode) { return s.drafts[operationKey(form, program, s.clientId)] || (mode === 'new' ? blankOperation(form, program) : exampleOperation(form, program, s.clientId)) }
export function makeFixtureDocument(kind: FixtureDocument['kind'], replaces?: string): FixtureDocument {
  return { id: crypto.randomUUID(), name: kind === 'Signed packet' ? 'synthetic-signed-packet.txt' : 'synthetic-evidence.txt', kind, bytes: kind === 'Signed packet' ? 'SYNTHETIC TEST ONLY. Example signed packet; Example Client / Example Staff, 2026-11-20. Not a real signature.' : 'SYNTHETIC TEST ONLY. Disposable local evidence; no client record or real document.', replaces, received: businessToday() }
}
export function activeMembers(draft: OperationDraft) {
  const asOf = opText(draft.values, 'asOf') || businessToday()
  if (!validOperationDate(asOf)) return []
  return draft.members.filter(m => validOperationDate(m.start) && m.start <= asOf && (!m.end || validOperationDate(m.end) && m.end >= m.start && m.end >= asOf))
}
export function householdCounts(draft: OperationDraft, profiles: Record<string, ProfileValues> = {}) {
  const asOf = opText(draft.values, 'asOf') || businessToday()
  const members = activeMembers(draft), counts = { total: members.length, children: 0, unknown: 0 }
  for (const member of members) {
    const profile = profiles[member.person], dob = profile && typeof profile.birthDate === 'string' ? profile.birthDate : ''
    if (!profile || profile.dobKnown !== 'Full DOB' || !validOperationDate(dob) || dob > asOf) { counts.unknown++; continue }
    const age = Number(asOf.slice(0, 4)) - Number(dob.slice(0, 4)) - Number(asOf.slice(5) < dob.slice(5))
    if (age < 18) counts.children++
  }
  return counts
}
export function householdValues(draft: OperationDraft, profiles: Record<string, ProfileValues> = {}): OperationValues {
  const counts = householdCounts(draft, profiles)
  return { ...draft.values, total: opText(draft.values, 'total') || (counts.total ? String(counts.total) : ''), children: opText(draft.values, 'children') || (counts.total ? String(counts.children) : '') }
}
export function selectHouseholdHead(draft: OperationDraft, person: string): OperationDraft {
  const asOf = opText(draft.values, 'asOf') || businessToday()
  let members = draft.members.map(m => ({ ...m, relationship: m.person === person ? 'Self' : m.relationship === 'Self' ? '' : m.relationship }))
  if (person && !activeMembers({ ...draft, members }).some(m => m.person === person)) members = [...members, { id: crypto.randomUUID(), person, start: asOf, end: '', relationship: 'Self' }]
  return { ...draft, values: { ...draft.values, head: person }, members }
}
export function householdForPerson(session: OperationSession, program: Wave2Program, asOf: string): OperationDraft | undefined {
  // A local edited household replaces its fixture; never resurrect its old head.
  const drafts = Object.entries(session.drafts).filter(([key]) => key.startsWith('household:shared:'))
  const candidates = drafts.length ? drafts.map(([, draft]) => draft) : [exampleOperation('household', program)]
  return candidates.find(draft => opText(draft.values, 'head') === session.clientId && activeMembers({ ...draft, values: { ...draft.values, asOf } }).filter(m => m.person === session.clientId && m.relationship === 'Self').length === 1)
}
export function enrollmentScope(session: OperationSession, program: Wave2Program, episodeId: string) {
  const draft = session.drafts[operationKey('program-enrollment', program, session.clientId)]
  const active = enrollmentFixtures(program, session.clientId)[0]
  if (episodeId !== active?.id || !draft || opText(draft.values, 'scope') !== 'Household') return { label: 'Individual', household: undefined }
  const household = householdForPerson(session, program, opText(draft.values, 'start') || businessToday())
  return { label: household ? 'Household' : 'Household needs review', household }
}
export function validateOperation(draft: OperationDraft, form: OperationForm, program: Wave2Program, clientId: string, today = businessToday(), context: { profiles?: Record<string, ProfileValues>; session?: OperationSession } = {}): Record<string, string> {
  const v = form === 'household' ? householdValues(draft, context.profiles) : draft.values, errors: Record<string, string> = {}
  if (!SYNTHETIC_CLIENTS.some(c => c.id === clientId)) errors.clientId = 'Choose an existing synthetic person. This form does not create a profile.'
  const fields = operationFields(form, program, v)
  for (const f of fields.filter(f => !f.readonly)) {
    const value = opText(v, f.key).trim(), list = opList(v, f.key)
    if (f.required && !(f.input === 'checks' ? list.length : value)) errors[f.key] = `${f.label} is required.`
    if (f.input === 'checks' && list.some(value => !f.options?.some(o => o.value === value))) errors[f.key] = 'Use the listed answers.'
    if (!value) continue
    if (['select', 'radio'].includes(f.input) && !['episode', 'parentId'].includes(f.key) && !f.options?.some(o => o.value === value)) errors[f.key] = 'Choose an applicable listed answer.'
    if (f.input === 'number' && (!Number.isFinite(Number(value)) || Number(value) < 0)) errors[f.key] = 'Enter a nonnegative number. Blank is distinct from zero.'
    if (f.input === 'date' && !validOperationDate(value)) errors[f.key] = 'Enter a valid calendar date.'
    if (f.key.endsWith('Zip') && !/^\d{5}(?:-\d{4})?$/.test(value)) errors[f.key] = 'Enter a five-digit ZIP or ZIP+4.'
    if (f.key.endsWith('State') && !/^[A-Za-z]{2}$/.test(value)) errors[f.key] = 'Use a two-letter state abbreviation.'
    if (f.input === 'tel' && (value.replace(/\D/g, '').length < 7 || value.replace(/\D/g, '').length > 15)) errors[f.key] = 'Enter a valid phone number.'
    if (value.length > 2000) errors[f.key] = 'Keep this preview value to 2,000 characters.'
  }
  if (form === 'household') {
    if (opText(v, 'asOf') && !validOperationDate(opText(v, 'asOf'))) errors.asOf = 'Enter a valid membership as-of date.'
    for (const key of ['total', 'children']) if (opText(v, key) && !Number.isInteger(Number(opText(v, key)))) errors[key] = 'Enter a whole-number count.'
    const total = opText(v, 'total'), children = opText(v, 'children'), counts = householdCounts(draft, context.profiles)
    if (total === '' && children !== '') errors.total = 'Supply total members to check the entered child count. The household form itself remains optional outside CAP.'
    if (total !== '' && Number(total) < 1) errors.total = 'A collected household must include at least one member.'
    if (total !== '' && children !== '' && (Number(children) > Number(total) - (counts.total - counts.children - counts.unknown) || Number(children) < counts.children)) errors.children = 'Children must fit within total members and include the linked children with known birth dates.'
    if (total !== '' && activeMembers(draft).length > Number(total)) errors.members = 'Dated linked members exceed the reported household total.'
    for (const [i, m] of draft.members.entries()) {
      if (!SYNTHETIC_CLIENTS.some(c => c.id === m.person) || !validOperationDate(m.start) || m.end && (!validOperationDate(m.end) || m.end < m.start)) errors.members = `Member ${i + 1}: choose a person and valid membership dates.`
      if (m.relationship && !(EXISTING_HOUSEHOLD_RELATIONSHIPS as readonly string[]).includes(m.relationship)) errors.members = `Member ${i + 1}: choose an existing relationship to the head of household.`
      if (draft.members.some((other, j) => i !== j && other.person === m.person && m.start <= (other.end || '9999-12-31') && other.start <= (m.end || '9999-12-31'))) errors.members = 'Duplicate member has overlapping membership dates. Separate historical periods may be retained.'
    }
    if (opText(v, 'head') && !activeMembers(draft).some(m => m.person === opText(v, 'head') && m.relationship === 'Self')) errors.head = 'Link the head as an active dated member with relationship Self.'
  }
  if (form === 'program-enrollment') {
    if (opText(v, 'scope') === 'Household' && !householdForPerson(context.session || { ...createOperationSession(), clientId }, program, opText(v, 'start') || today)) errors.scope = 'Household enrollment requires this person to be the head of an active linked household on the start date.'
    if (opText(v, 'end') && opText(v, 'start') && opText(v, 'end') < opText(v, 'start')) errors.end = 'End date must be on or after this program episode start.'
    if (program === 'workforce' && ['turnedAway', 'exitTurnedAway'].some(k => /income|poverty|fpl/i.test(opText(v, k)) && (k === 'turnedAway' ? opText(v, 'status') === 'Not Qualified' : !!opText(v, 'end')))) errors.turnedAway = 'Workforce does not use income disqualification. Use the applicable reported program reason.'
  }
  if (['employment-income', 'income-evidence'].includes(form)) {
    if (opText(v, 'employmentStart') && opText(v, 'employmentEnd') && fields.some(f => f.key === 'employmentEnd') && opText(v, 'employmentEnd') < opText(v, 'employmentStart')) errors.employmentEnd = 'Employment end date precedes start date.'
    for (const row of draft.evidence) {
      if (!SYNTHETIC_CLIENTS.some(c => c.id === row.contributor) || !row.source.trim() || row.gross.trim() === '' || !Number.isFinite(Number(row.gross)) || Number(row.gross) < 0 || !['Weekly', 'Every two weeks', 'Twice monthly', 'Monthly', 'Quarterly', 'One time', 'Unknown'].includes(row.frequency) || !validOperationDate(row.start) || !validOperationDate(row.end) || row.end < row.start || !VERIFICATION_METHODS.includes(row.verification)) errors.evidence = 'Every evidence row needs an existing contributor, source, gross amount (zero is valid), frequency, verification and ordered period dates.'
      if (row.document && !draft.documents.some(d => d.id === row.document && !!d.bytes)) errors.evidence = 'An evidence document must reference an attached local fixture, not metadata alone.'
      if (opText(v, 'incomeSource') === 'No Income' && Number(row.gross) > 0) errors.evidence = 'A No Income answer conflicts with positive gross evidence; review the reported source.'
    }
    if (form === 'income-evidence' && !draft.evidence.length) errors.evidence = 'Add at least one income evidence row.'
  }
  if (form.includes('document')) {
    if (!parentChoices(form, program, clientId, opText(v, 'parentKind')).some(p => p.value === opText(v, 'parentId'))) errors.parentId = 'Choose a parent belonging to this person and program.'
    const current = draft.documents.filter(d => !draft.documents.some(other => other.replaces === d.id))
    if (!current.some(d => !!d.bytes)) errors.documents = 'Attach a disposable local fixture; metadata alone is not a received document.'
    if (opText(v, 'signed') === 'Yes' && !current.some(d => d.kind === 'Signed packet' && !!d.bytes)) errors.signed = 'Signature completion needs an actual signed-packet fixture, not a checked claim.'
    if (opText(v, 'checklist') === 'Required - not received' && current.some(d => !!d.bytes)) errors.checklist = 'A fixture is attached; reconcile the checklist receipt state.'
  }
  if (form === 'services') {
    const episode = enrollmentFixtures(program, clientId).find(e => e.id === opText(v, 'episode'))
    if (!episode) errors.episode = 'Choose an enrollment owned by this person in this program.'
    else if (opText(v, 'serviceDate') && (opText(v, 'serviceDate') < episode.start || episode.end && opText(v, 'serviceDate') > episode.end)) errors.serviceDate = 'Service date must fall within the linked episode, including closed historical episodes.'
    if (program === 'ato' && opText(v, 'serviceDate') > today) errors.serviceDate = 'Use today or an earlier date (America/Phoenix business date).'
    if (context.session && enrollmentScope(context.session, program, opText(v, 'episode')).label === 'Household needs review') errors.episode = 'Review the linked household enrollment: its head is no longer linked on the enrollment start date.'
  }
  return errors
}
