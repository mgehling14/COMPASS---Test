import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import ts from 'typescript'

function load(name, imports = {}) {
  const source = readFileSync(new URL(name, import.meta.url), 'utf8')
  const module = { exports: {} }
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  vm.runInNewContext(code, { module, exports: module.exports, structuredClone, require: id => { if (!(id in imports)) throw Error('Unexpected import: ' + id); return imports[id] } })
  return module.exports
}
const sources = load('wave2ProfileSources.ts')
const existing = load('wave2ExistingProfileChoices.ts')
const api = load('wave2ProfileModel.ts', { './wave2ProfileSources': sources, './wave2ExistingProfileChoices': existing })
const plain = value => JSON.parse(JSON.stringify(value))
const errors = (values, program) => plain(api.validateProfile(values, program, '2026-11-20'))
const visible = (values, program) => api.visibleProfileFields(program, values).map(f => f.key)

test('source inventory has 149 distinct field IDs; all collecting controls have a source', () => {
  assert.equal(sources.PROFILE_SOURCES.length, 149)
  assert.equal(new Set(sources.PROFILE_SOURCES.map(s => s.id)).size, 149)
  for (const id of ['8346', '8347']) assert.equal(sources.PROFILE_SOURCES.find(s => s.id === id).reviewStatus, 'Deactivated')
  assert.equal(new Set(api.PROFILE_FIELDS.map(f => f.key)).size, api.PROFILE_FIELDS.length)
  for (const field of api.PROFILE_FIELDS) assert.ok(field.source.includes(':') || sources.PROFILE_SOURCES.some(s => s.id === field.source), field.key)
  const unflagged = new Set(sources.PROFILE_SOURCES.filter(s => s.programs.length === 0).map(s => s.id))
  for (const field of api.PROFILE_FIELDS) assert.equal(unflagged.has(field.source), false, 'Unflagged collection: ' + field.source)
})
test('filled CAP, ATO, Workforce, GED and Financial Wellness examples validate without emergency or banking answers', () => {
  for (const program of api.ALL_PROFILE_PROGRAMS) assert.deepEqual(errors(api.exampleProfile(), program), {}, program)
})
test('ATO four program answers and shared city/state/ZIP are required; street lines remain optional', () => {
  const ato = api.exampleProfile()
  for (const key of ['atoReporting', 'workingSchool', 'studentStatus', 'education']) delete ato[key]
  assert.deepEqual(Object.keys(errors(ato, 'ato')).sort(), ['atoReporting', 'education', 'studentStatus', 'workingSchool'])
  const ged = api.exampleProfile()
  for (const key of ['residency', 'insurance', 'education', 'addressLine1', 'addressLine2', 'addressCounty', 'countyDate']) delete ged[key]
  assert.deepEqual(errors(ged, 'ged'), {})
  assert.ok(errors({ ...ged, addressCity: '', addressZip: '' }, 'ged').addressCity)
  assert.ok(errors({ ...ged, addressCity: '', addressZip: '' }, 'ged').addressZip)
  const atoOptional = { ...api.exampleProfile(), residency: '', insurance: '', race: [], ethnicity: '', gender: '', lgbtq: '', disability: 'Unknown/Not Reported' }
  assert.deepEqual(errors(atoOptional, 'ato'), {})
})
test('current quality choices validate and legacy missing responses are preserved for explicit review', () => {
  const base = api.exampleProfile()
  assert.deepEqual(errors({ ...base, ssnKnown: 'Unknown/Not Reported', ssn: 'hidden invalid value' }, 'workforce'), {})
  for (const ssnKnown of api.MISSING_RESPONSES.filter(v => v !== 'Unknown/Not Reported')) { const v = { ...base, ssnKnown, ssn: 'hidden invalid value' }; const before = JSON.stringify(v); assert.ok(errors(v, 'workforce').ssnKnown); assert.equal(errors(v, 'workforce').ssn, undefined); assert.equal(JSON.stringify(v), before) }
  assert.ok(errors({ ...base, ssnKnown: 'Full SSN', ssn: '1234' }, 'workforce').ssn)
  assert.equal(errors({ ...base, ssnKnown: 'Approximate or partial SSN reported', ssn: 'XXX-XX-1234' }, 'workforce').ssn, undefined)
  assert.equal(errors({ ...base, ssnKnown: 'Approximate or partial SSN reported', ssn: '' }, 'workforce').ssn, undefined)
  assert.ok(errors({ ...base, dobKnown: 'Full DOB', birthDate: '' }, 'ged').birthDate)
  assert.ok(errors({ ...base, dobKnown: 'Full DOB', birthDate: '2026-02-30' }, 'ged').birthDate)
  assert.ok(errors({ ...base, dobKnown: 'Full DOB', birthDate: '2027-01-01' }, 'ged').birthDate)
  assert.deepEqual(errors({ ...base, dobKnown: 'Approximate or Partial DOB Reported', birthDate: '', birthYear: '1995' }, 'ged'), {})
  assert.ok(errors({ ...base, dobKnown: 'Approximate or Partial DOB Reported', birthYear: '1995', birthDate: '1994-03-04' }, 'ged').birthYear)
  assert.deepEqual(errors({ ...base, dobKnown: 'Unknown/Not Reported', birthDate: '2026-02-30', birthYear: 'bad' }, 'ged'), {})
})
test('explicit name quality and mutually exclusive missing-response states do not fabricate answers', () => {
  const base = api.exampleProfile()
  assert.ok(errors({ ...base, firstName: '' }, 'cap').firstName)
  assert.deepEqual(errors({ ...base, firstName: '', lastName: '', nameQuality: 'Anonymous Profile' }, 'cap'), {})
  assert.deepEqual(errors({ ...base, firstName: '', lastName: '', nameQuality: 'Unknown/Not Reported' }, 'cap'), {})
  assert.ok(errors({ ...base, firstName: '', lastName: '', nameQuality: 'Partial, street name, or code name reported' }, 'cap').firstName)
  assert.ok(errors({ ...base, race: ['White', 'Client Refused'] }, 'ged').race)
  assert.equal(api.multiRacial({ race: ['Asian', 'White'] }), 'Yes')
  assert.equal(api.multiRacial({ race: ['Client Refused'] }), 'Not calculated')
})
test('Workforce required justice branches release when hidden and preserve their values', () => {
  const base = api.exampleProfile()
  assert.deepEqual(Object.keys(errors({ ...base, residency: '', education: '', felony: '', misdemeanor: '' }, 'workforce')).sort(), ['education', 'felony', 'misdemeanor', 'residency'])
  assert.ok(errors({ ...base, reentry: 'Yes' }, 'workforce').releaseDate)
  assert.ok(errors({ ...base, probation: 'Yes' }, 'workforce').lifetimeProbation)
  assert.ok(errors({ ...base, probation: 'Yes', lifetimeProbation: 'No' }, 'workforce').probationEnd)
  assert.ok(errors({ ...base, parole: 'Yes' }, 'workforce').paroleEnd)
  assert.deepEqual(errors({ ...base, probation: 'Yes', lifetimeProbation: 'Yes', probationEnd: 'bad' }, 'workforce'), {})
  const hidden = { ...base, reentry: 'No', releaseDate: 'bad', probation: 'No', lifetimeProbation: 'No', probationEnd: 'bad', probationPhone: 'x', parole: 'No', paroleEnd: 'bad' }
  const before = JSON.stringify(hidden)
  assert.deepEqual(errors(hidden, 'workforce'), {})
  assert.equal(JSON.stringify(hidden), before)
  assert.ok(!visible(hidden, 'workforce').includes('probationEnd'))
  assert.ok(visible({ ...hidden, probation: 'Yes' }, 'workforce').includes('probationEnd'))
  assert.deepEqual(errors({ ...base, felony: 'Yes', misdemeanor: 'Yes', convictions: '' }, 'workforce'), {})
})
test('program contexts keep one shared profile without validating hidden program values', () => {
  const session = api.createProfileSession('edit')
  session.values['sample-alex'].major = 'Synthetic astronomy'
  session.values['sample-alex'].schoolPhone = 'bad ATO-only phone'
  session.values['sample-alex'].probation = 'Yes'
  assert.ok(errors(session.values['sample-alex'], 'ato').schoolPhone)
  assert.equal(errors(session.values['sample-alex'], 'ged').schoolPhone, undefined)
  assert.equal(errors(session.values['sample-alex'], 'ged').lifetimeProbation, undefined)
  assert.equal(session.values['sample-alex'].major, 'Synthetic astronomy')
  assert.equal(session.values['sample-jordan'].major, undefined)
  assert.equal(api.profileSessionDirty(session), true)
  assert.equal(api.profileSessionDirty(api.createProfileSession('new')), false)
})
test('optional banking and contact values validate only in their applicable visible branch', () => {
  const base = api.exampleProfile()
  assert.ok(errors({ ...base, banked: 'Yes', accounts: ['None', 'Checking'] }, 'financial-wellness').accounts)
  assert.deepEqual(errors({ ...base, banked: 'No', accounts: ['None', 'Checking'] }, 'financial-wellness'), {})
  assert.deepEqual(errors({ ...base, banked: 'Yes', accounts: ['None', 'Checking'] }, 'ged'), {})
  assert.ok(errors({ ...base, email: 'not-an-email' }, 'cap').email)
  assert.ok(errors({ ...base, emergency1Phone: 'short' }, 'cap').emergency1Phone)
  assert.ok(errors({ ...base, addressZip: 'AZ85201' }, 'ged').addressZip)
  assert.ok(errors({ ...base, education: 'invented option' }, 'ged').education)
})
test('legacy diagnostic fields stay excluded; optional Workforce disability details reuse COMPASS choices', () => {
  assert.equal(api.PROFILE_FIELDS.some(f => f.source === '7612'), false)
  for (const source of api.UNCONFIRMED_WORKFORCE_FIELDS) assert.ok(!api.PROFILE_FIELDS.some(f => f.source === source && !f.disabled))
  const detail = api.PROFILE_FIELDS.find(f => f.source === '8344')
  assert.equal(!!detail.disabled, false)
  assert.deepEqual(plain(detail.options), plain(existing.EXISTING_PROFILE_CHOICES.cmps_disability))
  assert.equal(api.requiredProfileField(detail, 'workforce', { disability: 'Yes' }), false)
})

test('preview choices exactly match existing COMPASS choices without importing its data service', () => {
  const file = readFileSync(new URL('clientProfile.ts', import.meta.url), 'utf8')
  const tree = ts.createSourceFile('clientProfile.ts', file, ts.ScriptTarget.Latest, true)
  let dictionary
  function visit(node) { if (ts.isVariableDeclaration(node) && node.name.getText(tree) === 'FIELD_OPTION_OVERRIDES') dictionary = node.initializer; ts.forEachChild(node, visit) }
  visit(tree); assert.ok(dictionary)
  for (const [key, options] of Object.entries(existing.EXISTING_PROFILE_CHOICES)) {
    const original = dictionary.properties.find(p => p.name.getText(tree) === key)
    assert.ok(original, key)
    assert.deepEqual(plain(options), original.initializer.elements.map(e => e.text), key)
  }
  for (const [key, legacy] of [['nameQuality','cmps_namedataquality'],['dobKnown','cmps_dateofbirthknown'],['race','cmps_race'],['ethnicity','cmps_ethnicity'],['language','cmps_primarylanguage'],['gender','cmps_gender'],['military','cmps_areyouausmilitaryveteran'],['disabilityType','cmps_disability'],['contactDays','cmps_bestdaystocontact'],['contactTimes','cmps_besttimestocontact']]) assert.deepEqual(plain(api.PROFILE_FIELDS.find(f => f.key === key).options), plain(existing.EXISTING_PROFILE_CHOICES[legacy]), key)
})
test('meeting controls use radio buttons and optional contact checkbox groups', () => {
  for (const key of ['nameQuality','ssnKnown','dobKnown','residency','language','leafEmployee','foodBenefits','homebound','immigrantFarmWorker','seasonalFarmWorker','disability','gender','lgbtq','workingSchool','attendanceMode','banked','felony','misdemeanor','probation','parole']) assert.equal(api.PROFILE_FIELDS.find(f => f.key === key).input, 'radio', key)
  for (const key of ['contactDays','contactTimes']) { const field=api.PROFILE_FIELDS.find(f=>f.key===key);assert.equal(field.input,'checks');for(const program of api.ALL_PROFILE_PROGRAMS)assert.equal(api.requiredProfileField(field,program,{}),false) }
  for (const key of ['homebound','immigrantFarmWorker','seasonalFarmWorker']) assert.equal(api.PROFILE_FIELDS.find(f=>f.key===key).section,'Demographics')
})
test('CAP and Workforce USCIS is optional; AHCCCS ID depends on selected insurance', () => {
  for (const program of ['cap','workforce']) {
    const values={...api.exampleProfile(),residency:'Legal Resident'}
    assert.ok(visible(values,program).includes('uscisNumber'));assert.equal(errors(values,program).uscisNumber,undefined)
    assert.equal(visible({...values,residency:'U.S. Citizen'},program).includes('uscisNumber'),false)
  }
  const base=api.exampleProfile()
  assert.equal(api.PROFILE_FIELDS.find(f=>f.key==='insurance').input,'checks')
  assert.equal(visible(base,'cap').includes('ahcccs'),false)
  assert.ok(visible({...base,insurance:['AHCCCS']},'cap').includes('ahcccs'))
  assert.equal(errors({...base,insurance:[],insuranceReported:''},'cap').insurance!==undefined,true)
  assert.deepEqual(errors({...base,insurance:[],insuranceReported:'Reported coverage pending list'},'cap'),{})
  assert.deepEqual(errors({...base,insurance:['AHCCCS'],insuranceReported:''},'cap'),{})
  assert.deepEqual(errors({...base,insurance:[],insuranceReported:'',ahcccs:'preserved-hidden'},'ged'),{})
})
test('disability screening is required agency-wide and optional details appear for every program Yes', () => {
  for(const program of api.ALL_PROFILE_PROGRAMS)assert.ok(errors({...api.exampleProfile(),disability:''},program).disability)
  for (const program of api.ALL_PROFILE_PROGRAMS) {
    assert.ok(visible({...api.exampleProfile(),disability:'Yes'},program).includes('disabilityType'))
    assert.equal(errors({...api.exampleProfile(),disability:'Yes',disabilityType:[]},program).disabilityType,undefined)
    assert.ok(errors({...api.exampleProfile(),disability:'Yes',disabilityType:['invented']},program).disabilityType)
  }
  const v={...api.exampleProfile(),disability:'Yes',disabilityType:['Physical','Deaf/Hard of Hearing']}
  assert.deepEqual(errors(v,'workforce'),{})
  v.disability='No';assert.equal(visible(v,'workforce').includes('disabilityType'),false);assert.deepEqual(plain(v.disabilityType),['Physical','Deaf/Hard of Hearing']);assert.deepEqual(errors(v,'workforce'),{})
})
test('profile relationship is removed and school address has only two optional lines', () => {
  assert.equal(api.PROFILE_FIELDS.some(f=>f.key==='householdRelationship'),false)
  assert.deepEqual(plain(api.PROFILE_FIELDS.filter(f=>f.source==='9781').map(f=>f.key)),['schoolLine1','schoolLine2'])
  assert.deepEqual(errors({...api.exampleProfile(),schoolCity:'retained',schoolState:'unvalidated historic value',schoolZip:'historic'},'ato'),{})
  assert.equal(api.PROFILE_FIELDS.find(f=>f.key==='birthPlace').input,'text')
  const state = api.PROFILE_FIELDS.find(f=>f.key==='addressState')
  assert.equal(state.input,'select');assert.ok(state.options.includes('AZ'))
  const source=readFileSync(new URL('../App.tsx',import.meta.url),'utf8'),tree=ts.createSourceFile('App.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX)
  let original;function visit(n){if(ts.isVariableDeclaration(n)&&n.name.getText(tree)==='US_STATE_OPTIONS')original=n.initializer.elements.map(e=>e.text);ts.forEachChild(n,visit)}visit(tree)
  assert.deepEqual(plain(state.options),original)
})
test('simplified veteran status does not collect or clear detailed historic military answers', () => {
  const v={...api.exampleProfile(),military:'Yes',militaryBranches:'Retained legacy report',enlisted:'bad historical value'}
  assert.equal(visible(v,'workforce').includes('enlisted'),false)
  assert.deepEqual(errors(v,'workforce'),{});assert.equal(v.enlisted,'bad historical value')
  assert.match(api.PROFILE_FIELDS.find(f=>f.key==='military').label,/veteran and\/or active military/)
})

test('current profile city, state and ZIP are required across programs with AZ default and optional street lines', () => {
  assert.equal(api.blankProfile().addressState,'AZ')
  for (const program of api.ALL_PROFILE_PROGRAMS) {
    assert.deepEqual(errors({...api.exampleProfile(),addressLine1:'',addressLine2:''},program),{})
    for (const key of ['addressCity','addressState','addressZip']) assert.ok(errors({...api.exampleProfile(),[key]:''},program)[key],program+'/'+key)
  }
})
