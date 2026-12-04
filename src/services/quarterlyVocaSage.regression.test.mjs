import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { compileFunction } from 'node:vm'
import ts from 'typescript'

const modules = new Map()
function load(url) {
  if (modules.has(url.href)) return modules.get(url.href)
  const source = readFileSync(url, 'utf8')
  const module = { exports: {} }
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } })
  compileFunction(outputText, ['require', 'module', 'exports'])((name) => load(new URL(name + '.ts', url)), module, module.exports)
  modules.set(url.href, module.exports)
  return module.exports
}
const { calculateQuarterlyVocaSage } = load(new URL('./reporting/quarterlyVocaSage.ts', import.meta.url))

const Q1 = { fiscalYear: 2027, quarter: 1, start: '2026-10-01', end: '2026-12-31', yearStart: '2026-10-01', calendar: 'October' }
const Q2 = { ...Q1, quarter: 2, start: '2027-01-01', end: '2027-03-31' }
const TOTAL = 'Agency total'
const UNKNOWN = 'Unknown / Not Reported'
const section = (report, id) => report.sections.find((item) => item.id === id)
const row = (report, id, program = TOTAL) => section(report, id).rows.find((item) => item.Program === program)
const metric = (report, label) => report.metrics.find((item) => item.label === label)
const download = (report, id, program = TOTAL) => report.downloads.find((item) => item.id === id).rows.filter((item) => item.ReportingProgram === program)
const contributed = (rows) => rows.reduce((sum, item) => sum + item.Contribution, 0)

function fixture() {
  const tables = { Client_Profile: [], ProgramEnrollment: [], Services: [], VOCAForm: [], AdultSafetyPlan: [], ChildSafetyPlan: [], documents: [], Links: [] }
  const snapshot = { tables, unavailable: {}, unavailableFields: {}, warnings: [], displayIds: {} }
  let serial = 0
  function id(table) {
    const count = ++serial, guid = `00000000-0000-0000-0000-${count.toString(16).padStart(12, '0')}`
    snapshot.displayIds[guid] = `${table}-${count}`
    return guid
  }
  function client(fields = {}) {
    const guid = id('CP')
    tables.Client_Profile.push({ document_id: guid, NameDataQuality: 'Full Name Reported', ...fields })
    return guid
  }
  function enrollment(parent, fields = {}) {
    const guid = id('PE')
    tables.ProgramEnrollment.push({ RecordID: guid, Program: 'DV Outreach', ProjectType: 'Services Only',
      ServiceStartDate: '2026-10-01', ServiceEndDate: null, Funder: 'VOCA', ClientType: 'Adult', ...fields })
    tables.documents.push({ RecordId: guid, ParentId: parent })
    return guid
  }
  function service(parent, fields = {}) {
    const guid = id('SV')
    tables.Services.push({ RecordID: guid, DateofService: '2026-10-04', Funder: 'VOCA', Minutes: 30, ...fields })
    tables.Links.push({ LinkFromId: guid, LinkToId: parent })
    return guid
  }
  function form(enrollmentId, fields = {}, claimedClient = '') {
    const guid = id('VF')
    tables.VOCAForm.push({ RecordID: guid, CreationDate: '2026-10-06', ...fields })
    tables.Links.push({ LinkFromId: guid, LinkToId: enrollmentId })
    if (claimedClient) tables.documents.push({ RecordId: guid, ParentId: claimedClient })
    return guid
  }
  const run = (family = 'voca', period = Q1, asOf = '2027-04-01') => calculateQuarterlyVocaSage({ family, period, program: 'All eligible programs', asOf, snapshot })
  return { snapshot, tables, client, enrollment, service, form, run }
}

test('VOCA requesting includes receiving, diagnoses funder mismatches and deduplicates agency totals', () => {
  const data = fixture()
  const continuing = data.client({ NameDataQuality: 'Anonymous Profile', first_name: 'Ordinary', last_name: 'Example' })
  const continuingEnrollment = data.enrollment(continuing, { Funder: 'DES', ServiceStartDate: '2026-09-10', ServiceEndDate: '2026-10-15' })
  const first = data.service(continuingEnrollment)
  const second = data.service(continuingEnrollment, { DateofService: '2026-10-11' })
  data.tables.Services.push({ ...data.tables.Services.at(-1) })

  const reopened = data.client({ first_name: 'Anonymous' })
  data.enrollment(reopened, { Program: 'CAAFA Shelter', ServiceStartDate: '2026-09-15', ServiceEndDate: '2026-09-30' })
  data.service(data.enrollment(reopened, { Program: 'CAAFA Shelter', ServiceStartDate: '2026-10-02' }))
  data.service(data.enrollment(reopened, { Program: 'Faith House', ServiceStartDate: '2026-10-03' }))
  const requesting = data.client()
  const requestEnrollment = data.enrollment(requesting, { Program: 'Faith House', ServiceStartDate: '2026-10-20' })
  data.service(requestEnrollment, { Funder: 'DES', DateofService: '2026-10-22' })
  const serviceOnly = data.client()
  data.service(data.enrollment(serviceOnly, { Program: 'DVSTOP', Funder: null }))
  const oldRequestOnly = data.client()
  data.enrollment(oldRequestOnly, { Program: 'Autumn House', ServiceStartDate: '2026-09-20' })
  const ovwOnly = data.client()
  data.service(data.enrollment(ovwOnly, { Funder: 'OVW-Late Life' }), { Funder: 'OVW-Late Life' })
  const january = data.client()
  data.service(data.enrollment(january, { ServiceStartDate: '2027-01-01' }), { DateofService: '2027-01-03' })

  const report = data.run()
  const agency = row(report, 'voca-cohort')
  assert.deepEqual(
    [agency.Requesting, agency.Receiving, agency.New, agency.Continuing, agency.Anonymous, agency.FundingMismatchServices],
    [4, 3, 2, 1, 1, 3],
  )
  assert.equal(row(report, 'voca-cohort', 'CAAFA Shelter').Receiving, 1)
  assert.equal(row(report, 'voca-cohort', 'Faith House').Receiving, 1)
  assert.equal(row(report, 'voca-cohort', 'Faith House').Requesting, 2)
  const requests = download(report, 'voca-requesting-clients'), receiving = download(report, 'voca-receiving-clients')
  assert.equal(contributed(requests), 4)
  assert.equal(contributed(receiving), 3)
  const requestClientIds = new Set(requests.filter((item) => item.Contribution).map((item) => item.ClientGUID))
  for (const item of receiving) assert.ok(requestClientIds.has(item.ClientGUID))
  assert.deepEqual(new Set(receiving.filter((item) => item.ClientGUID === continuing).map((item) => item.SourceID)), new Set([first, second]))
  assert.equal(receiving.find((item) => item.SourceID === first).EnrollmentFunder, 'DES')
  assert.equal(receiving.find((item) => item.SourceID === first).ServiceFunder, 'VOCA')
  assert.equal(receiving.find((item) => item.SourceID === first).SourceRecordID, data.snapshot.displayIds[first])
  assert.equal(requests.find((item) => item.ClientGUID === requesting).SourceID, requestEnrollment)
  assert.ok(!requests.some((item) => [ovwOnly, oldRequestOnly, january].includes(item.ClientGUID)))
  const status = download(report, 'voca-client-status')
  assert.equal(status.find((item) => item.ClientGUID === continuing).StatusEnrollmentGUID, continuingEnrollment)
  assert.equal(status.find((item) => item.ClientGUID === reopened).Anonymous, false)
})

test('VOCA status uses the first fiscal opening and the selected quarter/as-of date', () => {
  const data = fixture()
  const continuing = data.client()
  data.enrollment(continuing, { ServiceStartDate: '2026-10-02', ServiceEndDate: '2026-11-07' })
  data.service(data.enrollment(continuing, { ServiceStartDate: '2027-01-01' }), { DateofService: '2027-01-06' })
  const newClient = data.client()
  data.service(data.enrollment(newClient, { ServiceStartDate: '2027-01-03' }), { DateofService: '2027-01-07' })
  assert.equal(metric(data.run(), 'Receiving services').value, 0)
  const report = data.run('voca', Q2)
  assert.equal(metric(report, 'Receiving services').value, 2)
  assert.equal(metric(report, 'New recipients').value, 1)
  assert.equal(metric(report, 'Continuing recipients').value, 1)
  assert.equal(metric(data.run('voca', Q2, '2027-01-06'), 'Receiving services').value, 1)
})

test('VOCA demographic selection uses linked quarter participants, valid form dates and documented choices', () => {
  const data = fixture()
  const person = data.client({ race: 'SENSITIVE_PROFILE_RACE', first_name: 'SENSITIVE_PROFILE_NAME' })
  const active = data.enrollment(person)
  data.service(active, { AdditionalServiceDetailOther: 'SENSITIVE_SERVICE_DETAIL' })
  const otherEnrollment = data.enrollment(person, { Program: 'Faith House' })
  data.form(otherEnrollment, { CreationDate: '2026-12-10', VOCARaceEthnicity: 'Not linked to this service' })
  data.form(active, { CreationDate: '2026-10-02', VOCAAgeatTimeofVictimization: '0 - 12' })
  const chosen = data.form(active, {
    CreationDate: '2026-10-06',
    VOCAAgeatTimeofVictimization: '18 - 24',
    VOCARaceEthnicity: 'Multiple Races',
    VOCAVictimizationType: 'Domestic and/or Family Violence|Adult Sexual Assault|Homeless|Adult Sexual Assault',
    SpecialClassification: 'Homeless|Deaf/Hard of Hearing',
    SpecialClassificationOther: 'SENSITIVE_FORM_DETAIL',
  })
  data.form(active, { CreationDate: '2026-10-06', VOCARaceEthnicity: 'Asian' })
  data.form(active, { CreationDate: '2027-01-01', VOCAAgeatTimeofVictimization: '60 and older' })
  data.form(active, { CreationDate: '', VOCARaceEthnicity: 'Undated' })

  const wrongParent = data.client()
  const wrongParentEnrollment = data.enrollment(wrongParent)
  data.service(wrongParentEnrollment)
  data.form(wrongParentEnrollment, { CreationDate: '2026-12-30', VOCAAgeatTimeofVictimization: '60 and older' }, person)
  const specialOnly = data.client()
  const specialOnlyEnrollment = data.enrollment(specialOnly)
  data.service(specialOnlyEnrollment)
  data.form(specialOnlyEnrollment, { VOCAVictimizationType: 'Homeless|Veterans', SpecialClassification: 'Homeless' })
  const futureOnly = data.client()
  const futureEnrollment = data.enrollment(futureOnly)
  data.service(futureEnrollment)
  data.form(futureEnrollment, { CreationDate: '2027-01-05', VOCAAgeatTimeofVictimization: '60 and older' })

  const report = data.run()
  assert.equal(metric(report, 'Receiving services').value, 4)
  const demographics = download(report, 'voca-receiving-demographics')
  const selected = demographics.find((item) => item.ClientGUID === person)
  assert.equal(selected.FormGUID, chosen)
  assert.equal(selected.FormRecordID, data.snapshot.displayIds[chosen])
  assert.equal(selected.AgeAtVictimization, '18 - 24')
  assert.equal(selected.RaceEthnicity, 'Multiple Races')
  assert.equal(selected.QualifyingForms, 3)
  assert.equal(selected.ConflictingForms, true)
  assert.equal(selected.VictimizationTypes, 'Domestic and/or Family Violence|Adult Sexual Assault')
  assert.equal(selected.MultipleVictimizations, true)
  assert.equal(demographics.find((item) => item.ClientGUID === specialOnly).MultipleVictimizations, false)
  assert.equal(demographics.find((item) => item.ClientGUID === wrongParent).AgeAtVictimization, UNKNOWN)
  assert.equal(demographics.find((item) => item.ClientGUID === futureOnly).FormGUID, '')
  assert.equal(contributed(demographics), 4)
  assert.equal(section(report, 'voca-victimization').rows.find((item) => item.Program === TOTAL && item.Dimension === 'Multiple victimizations').Clients, 1)
  assert.equal(section(report, 'voca-special-classifications').rows.find((item) => item.Program === TOTAL && item.Category === 'Homeless').Clients, 2)
  assert.match(section(report, 'voca-gender-identity').unavailable, /could not be verified/)
  assert.match(report.warnings.join(' '), /conflicting eligible VOCA forms/)
  const early = download(data.run('voca', Q1, '2026-10-04'), 'voca-receiving-demographics')
  assert.equal(early.find((item) => item.ClientGUID === person).AgeAtVictimization, '0 - 12')
  assert.doesNotMatch(JSON.stringify(report.downloads), /SENSITIVE/)
})

test('VOCA direct-service categories come from the panel and reconcile people, occurrences and time', () => {
  const data = fixture()
  const a = data.enrollment(data.client())
  const classification = 'Information about Victim Rights, How to Obtain Notifications, etc.'
  const multi = data.service(a, { Minutes: 45,
    DirectServiceCategories: 'Information and Referral|Emotional Support or Safety Services|Information and Referral',
    InformationandReferral: `${classification}|Referral to Other Victim Services Programs`,
    EmotionalSupportorSafetyServices: 'Individual counseling', PersonalAdvocacyAccompaniment: 'Individual Advocacy',
  })
  const repeated = data.service(a, { Minutes: 30, DirectServiceCategories: 'Information and Referral', InformationandReferral: classification })
  const b = data.enrollment(data.client())
  const unlabeled = data.service(b, { Minutes: '', ServiceCategory: 'Emotional Support or Safety Services', Service: 'Individual counseling' })
  const report = data.run()
  const agency = section(report, 'voca-direct-services').rows.filter((item) => item.Program === TOTAL)
  const classified = agency.find((item) => item.Category === 'All classified direct services')
  const information = agency.find((item) => item.Category === 'Information and Referral' && item.Classification === 'Category total')
  const subcategory = agency.find((item) => item.Classification === classification)
  assert.deepEqual([classified.Recipients, classified.Occurrences, classified.Minutes, classified.Hours], [1, 2, 75, 1.25])
  assert.deepEqual([information.Recipients, information.Occurrences, information.Minutes], [1, 2, 75])
  assert.deepEqual([subcategory.Recipients, subcategory.Occurrences], [1, 2])
  assert.ok(!agency.some((item) => item.Classification === 'Individual Advocacy'))
  assert.equal(agency.find((item) => item.Category === UNKNOWN).MissingMinutes, 1)
  assert.equal(agency.find((item) => item.Category === UNKNOWN).Hours, null)

  const evidence = download(report, 'voca-direct-service-records')
    .filter((item) => item.Category === 'Information and Referral' && item.Classification === 'Category total')
  assert.deepEqual(evidence.map((item) => item.SourceID), [multi, repeated])
  assert.deepEqual(evidence.map((item) => item.RecipientContribution), [1, 0])
  assert.equal(contributed(evidence), 2)
  assert.equal(new Set(evidence.map((item) => item.CountKey)).size, 2)
  const time = download(report, 'voca-funded-service-time')
  assert.deepEqual(time.map((item) => item.SourceID), [multi, repeated, unlabeled])
  assert.deepEqual(time.map((item) => item.Minutes), [45, 30, null])
  assert.deepEqual([row(report, 'voca-funded-service-hours').Minutes, row(report, 'voca-funded-service-hours').MissingMinutes], [75, 1])
  assert.equal(metric(report, 'VOCA-funded service records').value, 3)
  assert.equal(metric(report, 'Classified direct-service records').value, 2)
})

test('VOCA compensation information is an explicit choice independent of qualification', () => {
  const data = fixture()
  const a = data.enrollment(data.client(), { VictimCompensation: 'Victim Qualified for Compensation' })
  const b = data.enrollment(data.client(), { VictimCompensation: 'Provided Information on Compensation|Victim Not Qualified for Compensation' })
  const c = data.enrollment(data.client(), { Funder: '', ServiceStartDate: '2026-09-01', VictimCompensation: 'Provided Information on Compensation' })
  const qualifyingService = data.service(c)
  data.enrollment(data.client(), { VictimCompensation: 'N/A' })
  data.enrollment(data.client(), { VictimCompensation: null })
  const report = data.run()
  const compensation = row(report, 'voca-compensation')
  assert.deepEqual([compensation.Information, compensation.Qualified, compensation.NotQualified, compensation.Unknown], [2, 1, 1, 1])
  assert.equal(metric(report, 'Received compensation information').value, 2)
  const evidence = download(report, 'voca-compensation-enrollments')
  const information = evidence.filter((item) => item.Metric === 'Provided information on compensation')
  assert.deepEqual(new Set(information.map((item) => item.SourceID)), new Set([b, c]))
  assert.equal(information.find((item) => item.SourceID === c).QualifyingServiceGUID, qualifyingService)
  assert.equal(information.find((item) => item.SourceID === c).QualifyingDate, '2026-10-04')
  assert.equal(contributed(evidence.filter((item) => item.Metric === 'Unknown compensation status')), 1)
  assert.equal(evidence.find((item) => item.SourceID === a).Metric, 'Victim qualified for compensation')
})

test('SAGE counts actual safety and counseling service records and classifies their recorded time', () => {
  const data = fixture()
  const adult = data.client({ dob: '2016-10-01' })
  const faith = data.enrollment(adult, { Program: 'Faith House', ProjectType: 'Transitional Housing' })
  const physical = data.service(faith, { Service: 'Physcial Safety Planning', ServiceCategory: 'Safety & Crisis Response', Minutes: 25 })
  const emotional = data.service(faith, { Service: 'Emotional Safety Planning', ServiceCategory: 'Safety & Crisis Response', Minutes: 35 })
  data.service(faith, { Service: 'Indivdual Counseling', ServiceCategory: 'Emotional Wellness & Healing', Minutes: 40 })
  data.service(faith, { Service: 'Individual Counseling', ServiceCategory: 'Emotional Wellness & Healing', Minutes: null })
  const child = data.enrollment(data.client(), { ClientType: 'Child', Program: 'REACH Center' })
  const childService = data.service(child, { Service: 'Physical Safety Planning', ServiceCategory: 'Safety & Crisis Response' })
  const autumn = data.enrollment(data.client(), { Program: 'Autumn House', ProjectType: 'Transitional Housing' })
  data.service(autumn, { Service: 'Physical Safety Planning' })
  const noService = data.enrollment(data.client(), { ClientType: 'Child' })
  data.tables.ChildSafetyPlan.push({ RecordID: 'FormOnly', PlanCompletionDate: '2026-11-30', EnrollmentGUID: noService })
  data.service(data.enrollment(data.client()), { Service: 'Tech Safety Planning' })
  data.service(data.enrollment(data.client(), { ClientType: '' }), { Service: 'Emotional Safety Planning' })
  data.service(data.enrollment(data.client()), { Funder: 'OVW-Late Life', Service: 'Physical Safety Planning' })
  const report = data.run('sage')
  const safety = row(report, 'sage-safety-planning')
  assert.deepEqual([safety.Adult, safety.Child, safety.Unknown], [1, 1, 1])
  assert.equal(row(report, 'sage-safety-planning', 'DV Shelter').Adult, 1)
  assert.equal(row(report, 'sage-safety-planning', 'REACH Center').Child, 1)
  assert.equal(metric(report, 'Individual counseling recipients').value, 1)
  assert.equal(metric(report, 'Case management hours').value, 2.5)
  assert.equal(metric(report, 'Advocacy hours').value, 40 / 60)
  assert.equal(section(report, 'sage-named-hours').unavailable, undefined)
  const observed = download(report, 'sage-safety-planning-services')
  assert.ok(observed.some((item) => item.SourceID === physical && item.Contribution === 1))
  assert.ok(observed.some((item) => item.SourceID === emotional && item.Contribution === 0))
  assert.ok(observed.some((item) => item.SourceID === childService && item.Contribution === 1))
  assert.ok(observed.every((item) => item.SourceType === 'Services' && item.EnrollmentGUID !== autumn))
  assert.equal(contributed(observed), 3)
  const hours = section(report, 'sage-service-category-hours').rows.find((item) => item.Program === TOTAL && item.Category === 'Emotional Wellness & Healing')
  assert.deepEqual([hours.Minutes, hours.MissingMinutes], [40, 1])
})

test('optional dependencies preserve funded cohorts and distinguish unavailable values from zero', () => {
  const data = fixture()
  const enrollment = data.enrollment(data.client())
  data.service(enrollment)
  data.snapshot.unavailableFields['VOCAForm.VOCARaceEthnicity'] = 'Race unavailable'
  data.snapshot.unavailableFields['Client_Profile.NameDataQuality'] = 'Name quality unavailable'
  data.snapshot.unavailableFields['ProgramEnrollment.ServiceEndDate'] = 'Enrollment end unavailable'
  data.snapshot.unavailableFields['Services.Minutes'] = 'Minutes unavailable'
  data.snapshot.unavailableFields['Services.DirectServiceCategories'] = 'Panel unavailable'
  const report = data.run()
  assert.equal(metric(report, 'Receiving services').value, 1)
  assert.equal(metric(report, 'Anonymous recipients').value, null)
  assert.equal(metric(report, 'New recipients').value, null)
  assert.equal(metric(report, 'Classified direct-service records').value, null)
  assert.equal(download(report, 'voca-funded-service-time')[0].Minutes, null)
  assert.equal(section(report, 'voca-demographics').rows.find((item) => item.Program === TOTAL && item.Dimension === 'Race / ethnicity').Clients, null)
  assert.equal(section(report, 'voca-demographics').rows.find((item) => item.Program === TOTAL && item.Dimension === 'Age at victimization').Clients, 1)

  const noFormSource = fixture()
  noFormSource.service(noFormSource.enrollment(noFormSource.client()))
  noFormSource.snapshot.unavailable.VOCAForm = 'Read denied'
  assert.equal(metric(noFormSource.run(), 'Receiving services').value, 1)
  assert.equal(section(noFormSource.run(), 'voca-demographics').unavailable, 'Read denied')

  const incomplete = fixture()
  incomplete.enrollment(incomplete.client())
  incomplete.snapshot.unavailable.Services = 'Read denied'
  assert.equal(metric(incomplete.run(), 'Receiving services').value, null)
  assert.equal(metric(incomplete.run(), 'Requesting services').value, null)
  assert.equal(section(incomplete.run(), 'voca-cohort').unavailable, 'Read denied')
  assert.deepEqual(download(incomplete.run(), 'voca-receiving-clients'), [])
  assert.equal(metric(fixture().run(), 'Receiving services').value, 0)
})

test('SAGE service hour rules reconcile once per service and expose ambiguous labels and missing minutes', () => {
  const data = fixture(), person = data.client(), enrollment = data.enrollment(person)
  const add = (category, service, minutes, extra = {}) => data.service(enrollment, { ServiceCategory: category, Service: service, Minutes: minutes, ...extra })
  for (const [category, service] of [['Assessment', 'Adult'], ['FOCUS Meeting', 'Review'], ['Safety', 'Initial assessment'], ['Intake & Discharge', 'General Support'],
    ['Legal', 'Protective Order Assistance'], ['Basic', 'Child Care'], ['Safety', 'Planning'], ['Housing', 'Referrals'], ['Family Support', 'Parenting Support']]) add(category, service, 10)
  for (const service of ['General Support (all general, non-goal interactions)', 'Medical Forensic Exam Advocacy/Accompaniment', 'Food Assistance', 'Program Information Only', 'Hotel Voucher']) add('Family Support', service, 24)
  add('Case Management', 'General Support', null)
  add('Resource Navigation', 'Self-Advocacy Development', 60)
  add('Other', 'Other', 15)
  add('Other', '', null)
  add('Other', 'not a known service', 15)
  add('Assessment', 'Adult', 200, { Funder: 'Other' })
  add('Assessment', 'Adult', 200, { DateofService: '2026-09-30' })
  const report = data.run('sage'), detail = section(report, 'sage-named-hours'), records = download(report, 'sage-classified-service-hours')
  const expected = [['Case management', 10, 150, 0], ['Advocacy', 6, 120, 1], ['Needs review', 3, 30, 1]]
  for (const [label, count, minutes, missing] of expected) {
    const row = detail.rows.find(r => r.Program === TOTAL && r.Classification === label)
    assert.deepEqual([row.Occurrences, row.Minutes, row.Hours, row.MissingMinutes, row.Recipients], [count, minutes, minutes/60, missing, 1])
    const { sectionEvidence, metricEvidence } = load(new URL('./reporting/quarterlyEvidence.ts', import.meta.url))
    for (const key of ['Occurrences', 'Hours', 'MissingMinutes', 'Recipients']) {
      const evidence = sectionEvidence(report, detail, row, key)
      assert.equal(contributed(evidence.rows), row[key])
    }
    if (label !== 'Needs review') assert.equal(contributed(metricEvidence(report, metric(report, label + ' hours')).rows), row.Hours)
  }
  assert.equal(new Set(records.map(s => s.SourceID)).size, records.length)
  assert.match(report.warnings.join(' '), /3 VOCA-funded service record/)
  data.snapshot.unavailableFields['Services.Service'] = 'Service label unavailable'
  const unavailable = data.run('sage')
  assert.match(section(unavailable, 'sage-named-hours').unavailable, /Service label unavailable/)
  assert.equal(metric(unavailable, 'Advocacy hours').value, null)
})
