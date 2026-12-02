import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import { randomUUID } from 'node:crypto'
import ts from 'typescript'

// Keep generated examples on the same business date used by the validation fixtures.
class FixtureDate extends Date {
  constructor(...args) { if (args.length) super(...args); else super('2026-12-01T19:00:00Z') }
  static now() { return Date.parse('2026-12-01T19:00:00Z') }
}

function load(file, imports = {}) {
  const module = { exports: {} }
  const code = ts.transpileModule(readFileSync(new URL(file, import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  vm.runInNewContext(code, { module, exports: module.exports, structuredClone, Intl, Date: FixtureDate, crypto: { randomUUID }, require: id => { if (!(id in imports)) throw Error('Unexpected runtime dependency: ' + id); return imports[id] } })
  return module.exports
}
const catalog = load('wave2PreviewModel.ts'), sources = load('wave2OperationsSources.ts')
const api = load('wave2OperationsModel.ts', { './wave2PreviewModel': catalog, './wave2OperationsSources': sources, './wave2ExistingProfileChoices': load('wave2ExistingProfileChoices.ts') })
const errors = (d, form, p = 'cap', client = 'sample-alex') => JSON.parse(JSON.stringify(api.validateOperation(d, form, p, client, '2026-12-01')))
const example = (form, p = 'cap', client) => api.exampleOperation(form, p, client)
const fieldKeys = (d, form, p) => api.operationFields(form, p, d.values).map(f => f.key)
const chooseService = (d, p, category, match) => { d.values.category = category; d.values.service = api.serviceChoices(p, category).find(c => match.test(c.label)).value }

test('283 source fields remain individually referenced; every collecting control has a source', () => {
  assert.equal(sources.OPERATIONS_SOURCES.length, 283)
  assert.equal(new Set(sources.OPERATIONS_SOURCES.map(s => s.id)).size, 283)
  for (const form of api.OPERATION_FORMS) for (const p of catalog.WAVE2_PROGRAMS) {
    const d = example(form, p.id)
    for (const f of api.operationFields(form,p.id,d.values)) assert.ok(f.source.startsWith('Preview:') || sources.OPERATIONS_SOURCES.some(s => s.id === f.source), f.source)
  }
})
test('filled examples validate on every supported program route', () => {
  for (const f of catalog.WAVE2_FORMS.filter(f => api.OPERATION_FORMS.includes(f.id))) for (const p of f.programs) assert.deepEqual(errors(example(f.id,p), f.id,p), {}, f.id + '/' + p)
})
test('CAP requires household intake but Workforce optional household and FW optional income pass blank', () => {
  assert.ok(errors(api.blankOperation('household','cap'),'household').total)
  assert.deepEqual(errors(api.blankOperation('household','workforce'),'household','workforce'), {})
  const partial = api.blankOperation('household','workforce');partial.values.children='2';assert.ok(errors(partial,'household','workforce').total)
  assert.deepEqual(errors(api.blankOperation('employment-income','financial-wellness'),'employment-income','financial-wellness'), {})
  assert.equal(catalog.parsePreviewRoute('#/wave2/ato/forms/household/new').invalid, true)
})
test('child totals and dated duplicate memberships are checked without rewriting snapshots', () => {
  const d = example('household'); d.values.children='3'
  assert.ok(errors(d,'household').children)
  d.values.children='0';d.members.push({...d.members[0],id:'duplicate'})
  assert.match(errors(d,'household').members,/Duplicate/)
  d.members.pop();d.members[0].end='2025-12-31';assert.ok(errors(d,'household').members)
  d.members[0].end='2026-06-01';d.values.asOf='2026-12-01';assert.equal(api.activeMembers(d).length,1)
  d.members.push({...d.members[0],id:'later',start:'2026-06-02',end:''});assert.equal(errors(d,'household').members,undefined)
})
test('relationship to head belongs on dated membership using existing household-history choices', () => {
  const d=example('household');d.members[0].relationship='Self';d.members[1].relationship='Family/Friend'
  assert.deepEqual(errors(d,'household'),{})
  d.members[1].relationship='invented choice';assert.ok(errors(d,'household').members)
  d.members[1].relationship='Other';d.members[1].relationshipOther='Reported relationship';assert.deepEqual(errors(d,'household'),{})
  const file=readFileSync(new URL('householdHistory.ts',import.meta.url),'utf8'),tree=ts.createSourceFile('householdHistory.ts',file,ts.ScriptTarget.Latest,true)
  let original;function visit(n){if(ts.isVariableDeclaration(n)&&n.name.getText(tree)==='HOUSEHOLD_HISTORY_RELATIONSHIP_OPTIONS')original=n.initializer.elements.map(e=>e.text);ts.forEachChild(n,visit)}visit(tree)
  assert.deepEqual(JSON.parse(JSON.stringify(load('wave2ExistingProfileChoices.ts').EXISTING_HOUSEHOLD_RELATIONSHIPS)),original)
})
test('utility/rent/mortgage branches hide validation while retaining draft values', () => {
  const d=example('household');d.values.utilities=['Other'];assert.ok(errors(d,'household').otherUtility)
  d.values.otherUtility='Synthetic Other';assert.ok(fieldKeys(d,'household','cap').includes('otherFuel'))
  d.values.utilities=['City of Mesa'];assert.ok(fieldKeys(d,'household','cap').includes('comFuel'))
  d.values.landlordPhone='invalid';assert.ok(errors(d,'household').landlordPhone)
  d.values.housing='Own';assert.equal(errors(d,'household').landlordPhone,undefined);assert.equal(d.values.landlordPhone,'invalid')
  assert.ok(fieldKeys(d,'household','cap').includes('mortgageCompany'))
  assert.equal(fieldKeys(d,'household','workforce').includes('utilities'),false)
})
test('ATO track fields and read-only account scope preserve shared person and date identity', () => {
  const d=example('program-enrollment','ato');d.values.assetGoal='Small Business Development';d.values.llc='Yes'
  assert.ok(fieldKeys(d,'program-enrollment','ato').includes('llcDetails'))
  d.values.businessName='Synthetic business';d.values.assetGoal='Post-Secondary Education'
  assert.equal(fieldKeys(d,'program-enrollment','ato').includes('businessName'),false);assert.equal(d.values.businessName,'Synthetic business')
  d.values.end='2025-01-01';assert.ok(errors(d,'program-enrollment','ato').end)
  assert.ok(errors(d,'program-enrollment','ato').terminationStatus)
})
test('all-program closure, GED graduation and Workforce non-income turn-away remain distinct', () => {
  for(const p of catalog.WAVE2_PROGRAMS){ const d=example('program-enrollment',p.id); d.values.end='2026-11-01'; const e=errors(d,'program-enrollment',p.id);assert.ok(e.terminationReason);assert.ok(e.terminationStatus);d.values.terminationReason='Reported closure';d.values.terminationStatus='Positive';assert.deepEqual(errors(d,'program-enrollment',p.id),{});d.values.end='';d.values.terminationStatus='bad hidden';assert.equal(errors(d,'program-enrollment',p.id).terminationStatus,undefined) }
  const ged=example('program-enrollment','ged');ged.values.status='Graduated';assert.deepEqual(errors(ged,'program-enrollment','ged'),{});assert.equal(ged.values.end,undefined)
  const wf=example('program-enrollment','workforce');wf.values.status='Not Qualified';wf.values.turnedAway='Income too high';assert.ok(errors(wf,'program-enrollment','workforce').turnedAway);wf.values.turnedAway='Reported outside service area';assert.deepEqual(errors(wf,'program-enrollment','workforce'),{})
  assert.equal(wf.values.site,'MesaCAN Workforce');assert.equal(fieldKeys(ged,'program-enrollment','ged').includes('coach'),false)
})
test('income source stays one composite selection with independent multi-select type groups', () => {
  const d=example('employment-income');d.values.incomeSource=api.INCOME_SOURCES[2];d.values.noncashTypes=['SNAP','WIC'];d.values.otherTypes=['TANF','Child Support']
  const fs=api.operationFields('employment-income','cap',d.values);assert.equal(fs.find(f=>f.key==='incomeSource').input,'select');assert.equal(fs.find(f=>f.key==='noncashTypes').input,'checks');assert.equal(fs.find(f=>f.key==='otherTypes').input,'checks');assert.deepEqual(errors(d,'employment-income'),{})
  d.values.incomeSource='No Income';d.evidence=[];d.values.employmentAmount='invalid hidden';assert.deepEqual(errors(d,'employment-income'),{})
})
test('evidence has multiple contributors/periods and distinguishes missing amount from real zero', () => {
  const d=example('income-evidence');d.evidence[0].gross='';assert.ok(errors(d,'income-evidence').evidence)
  d.evidence[0].gross='0';assert.deepEqual(errors(d,'income-evidence'),{})
  d.evidence.push({...d.evidence[0],id:'two',contributor:'sample-jordan',start:'2026-09-01',end:'2026-09-30'});assert.deepEqual(errors(d,'income-evidence'),{})
  d.evidence[1].end='2026-08-31';assert.ok(errors(d,'income-evidence').evidence)
  d.evidence[1].end='2026-09-30';d.evidence[1].document='metadata-only';assert.ok(errors(d,'income-evidence').evidence)
  assert.equal(api.annualFrom90Days(''),null);assert.equal(api.annualFrom90Days('0'),0);assert.equal(api.annualFrom90Days('3000'),12000)
})
test('document parents are owner-scoped; signed checkbox needs bytes and replacement retains history', () => {
  const d=example('client-document');d.values.parentKind='Enrollment';d.values.parentId=api.enrollmentFixtures('cap','sample-jordan')[0].id;assert.ok(errors(d,'client-document').parentId)
  d.values.parentId=api.enrollmentFixtures('cap','sample-alex')[0].id;d.values.signed='Yes';assert.ok(errors(d,'client-document').signed)
  const signed=api.makeFixtureDocument('Signed packet');d.documents.push(signed);assert.deepEqual(errors(d,'client-document'),{})
  d.documents.push(api.makeFixtureDocument('Evidence',signed.id));assert.ok(errors(d,'client-document').signed)
  assert.equal(d.documents.some(row=>row.id===signed.id),true)
  d.documents=[];assert.ok(errors(d,'client-document').documents)
})
test('approved service picklists exclude Remove, unanswered and suggested additions and preserve audit IDs', () => {
  for(const p of ['cap','workforce','ged'])for(const category of api.serviceCategories(p))for(const c of api.serviceChoices(p,category)){assert.equal(sources.OPERATIONS_AUDIT.find(a=>a.id===c.value).answer,'Keep');assert.notEqual(c.value,'POL-080')}
  const cap=api.serviceChoices('cap','Referral');assert.ok(cap.some(c=>c.value==='POL-096'));assert.ok(cap.some(c=>c.value==='POL-116'));assert.equal(cap.some(c=>c.value==='POL-115'),false)
  assert.equal(api.serviceChoices('ged','GED').some(c=>/Teaching/.test(c.label)),false)
  assert.equal(api.serviceCategories('financial-wellness').includes('Coaching'),false)
})
test('CAP funder dispositions stay assistance-specific and services never take household award cost', () => {
  assert.equal(api.capFunderChoices('Utility Assistance').some(f=>f.label==='DES - LIHEAP'),true)
  assert.equal(api.capFunderChoices('Rent Assistance').some(f=>f.label==='DES - LIHEAP'),false)
  const d=example('services');assert.equal(fieldKeys(d,'services','cap').includes('cost'),false)
  d.values.assistanceType='Utility Assistance';d.values.funder='POL-133';assert.deepEqual(errors(d,'services'),{})
  d.values.assistanceType='Rent Assistance';assert.ok(errors(d,'services').funder)
})
test('ATO purchase detail requiredness releases for case management and future dates use Phoenix', () => {
  const d=example('services','ato');chooseService(d,'ato','Education',/Tuition$/)
  const missing=errors(d,'services','ato');for(const key of ['funder','cost','checkNumber','requestDate','institution'])assert.ok(missing[key],key)
  Object.assign(d.values,{funder:'ATO Match Funder (synthetic fixture)',cost:'1600',checkNumber:'DEMO-0001',requestDate:'2026-11-20',institution:'Synthetic College',serviceDate:'2026-11-30'});assert.deepEqual(errors(d,'services','ato'),{})
  chooseService(d,'ato','Business',/Other Business/);d.values.businessAsset='Other Business Expense';assert.ok(fieldKeys(d,'services','ato').includes('otherBusiness'));assert.deepEqual(errors(d,'services','ato'),{})
  d.values.serviceDate='2026-12-02';assert.ok(errors(d,'services','ato').serviceDate)
  chooseService(d,'ato','Case Management',/General/);d.values.serviceDate='2026-11-30';d.values.cost='invalid hidden';assert.deepEqual(errors(d,'services','ato'),{})
  assert.equal(api.businessToday(new Date('2026-12-02T02:00:00Z')),'2026-12-01')
})
test('Workforce raw minutes are retained at all rounding boundaries; cards require cost, clothing has none', () => {
  for(const [raw,expected] of [['',null],['-1',null],['0',0],['0.99',0],['1',5],['4.99',5],['5',5],['5.01',10],['10',10]])assert.equal(api.reportableMinutes(raw),expected,raw)
  const d=example('services','workforce');chooseService(d,'workforce','Support Services',/WalMart/);assert.ok(errors(d,'services','workforce').cost);d.values.cost='25';assert.deepEqual(errors(d,'services','workforce'),{});assert.equal(d.values.cardNumber,undefined)
  chooseService(d,'workforce','Support Services',/Clothing Boutique/);d.values.cost='bad hidden';assert.equal(fieldKeys(d,'services','workforce').includes('cost'),false);assert.deepEqual(errors(d,'services','workforce'),{})
})
test('GED test costs and reviewed subjects differ from hours-only prep; Official subset is explicitly unconfirmed', () => {
  const d=example('services','ged');chooseService(d,'ged','GED',/Practice Test/);assert.ok(errors(d,'services','ged').subject);assert.ok(errors(d,'services','ged').cost)
  const subjects=api.operationFields('services','ged',d.values).find(f=>f.key==='subject');assert.equal(subjects.options.length,5);assert.equal(subjects.options.some(s=>/Nonspecific/.test(s.label)),false)
  d.values.cost='7';d.values.subject='POL-277';assert.deepEqual(errors(d,'services','ged'),{})
  chooseService(d,'ged','GED',/Official/);const official=api.operationFields('services','ged',d.values).find(f=>f.key==='officialSubject');assert.equal(official.input,'text');assert.equal(official.provisional,true);assert.equal(official.options,undefined)
  chooseService(d,'ged','GED',/Test Navigation/);d.values.subject='bad hidden';d.values.cost='bad hidden';assert.deepEqual(errors(d,'services','ged'),{})
})
test('service episode ownership and historical dates are validated without creating services or people', () => {
  const d=example('services','workforce');d.values.episode=api.enrollmentFixtures('workforce','sample-jordan')[0].id;assert.ok(errors(d,'services','workforce').episode)
  d.values.episode=api.enrollmentFixtures('workforce','sample-alex')[1].id;d.values.serviceDate='2025-02-01';assert.deepEqual(errors(d,'services','workforce'),{})
  d.values.serviceDate='2026-02-01';assert.ok(errors(d,'services','workforce').serviceDate)
  assert.equal(api.operationKey('household','cap','sample-alex'),api.operationKey('household','workforce','sample-alex'))
  assert.notEqual(api.operationKey('program-enrollment','cap','sample-alex'),api.operationKey('program-enrollment','financial-wellness','sample-alex'))
})

test('linked counts derive age at the as-of date and manual overrides can include unlinked people', () => {
  const d=example('household');d.values.asOf='2026-12-01'
  const profiles={'sample-alex':{dobKnown:'Full DOB',birthDate:'2008-12-02'},'sample-jordan':{dobKnown:'Full DOB',birthDate:'1980-03-01'}}
  assert.deepEqual(JSON.parse(JSON.stringify(api.householdCounts(d,profiles))),{total:2,children:1,unknown:0})
  assert.equal(api.householdValues(d,profiles).children,'1')
  d.values.asOf='2026-12-02';assert.equal(api.householdCounts(d,profiles).children,0)
  profiles['sample-alex'].dobKnown='Approximate or Partial DOB Reported';assert.equal(api.householdCounts(d,profiles).unknown,1)
  d.values.total='5';d.values.children='3'
  assert.deepEqual(JSON.parse(JSON.stringify(api.validateOperation(d,'household','cap','sample-alex','2026-12-01',{profiles}))),{})
  d.values.total='1';assert.ok(api.validateOperation(d,'household','cap','sample-alex','2026-12-01',{profiles}).members)
  d.values.total='';d.values.children='';assert.equal(api.householdValues(d,profiles).total,'2')
  assert.equal(api.householdValues(d,profiles).children,'0')
})

test('household intake removes redundant inputs, keeps optional range choices and requires CAP street only', () => {
  for(const p of ['cap','workforce','financial-wellness']){
    const fields=api.operationFields('household',p,example('household',p).values)
    for(const key of ['adults','dependents','monthlyIncome'])assert.equal(fields.some(f=>f.key===key),false,key)
    for(const key of ['living','housing','composition'])assert.equal(fields.find(f=>f.key===key).input,'radio')
    assert.ok(fields.find(f=>f.key==='housing').options.some(o=>o.value==='Subsidized'))
    assert.equal(fields.find(f=>f.key==='addressState').input,'select')
    assert.equal(!!fields.find(f=>f.key==='addressLine1').required,p==='cap')
  }
  const ages=api.operationFields('household','workforce',{}).find(f=>f.key==='childAges')
  assert.equal(ages.input,'checks');assert.equal(!!ages.required,false);assert.equal(ages.options.length,6)
  const d=example('household','workforce');d.values.childAges=['< 1 yr','14 - 17 yrs'];assert.deepEqual(errors(d,'household','workforce'),{})
  d.values.monthlyIncome='invalid historic retained';d.values.adults='invalid';assert.deepEqual(errors(d,'household','workforce'),{})
})

test('utility statuses use only three radios; Other matches Mesa fuel choices and hides removed duplicate/address components', () => {
  const d=example('household');d.values.utilities=['SRP','City of Mesa','Southwest Gas','Other'];d.values.otherUtility='Demo Utility'
  const fields=api.operationFields('household','cap',d.values)
  for(const prefix of ['srp','com','swg','other']){
    const status=fields.find(f=>f.key===prefix+'Status');assert.equal(status.input,'radio');assert.equal(status.options.length,3)
    assert.match(fields.find(f=>f.key===prefix+'Holder').label,/account holder name$/)
  }
  assert.equal(fields.find(f=>f.key==='release').input,'radio');assert.equal(fields.find(f=>f.key==='release').options.length,2)
  assert.deepEqual(fields.find(f=>f.key==='comFuel').options,fields.find(f=>f.key==='otherFuel').options)
  assert.equal(fields.some(f=>f.key==='otherCompanyName'),false)
  for(const housing of ['Rent','Own']){d.values.housing=housing;const keys=fieldKeys(d,'household','cap');for(const prefix of ['landlord','mortgage'])for(const part of ['City','State','Zip'])assert.equal(keys.includes(prefix+part),false)}
  d.values.otherStatus='Client Refused';assert.ok(errors(d,'household').otherStatus)
  d.values.utilities=['SRP'];assert.equal(errors(d,'household').otherStatus,undefined);assert.equal(d.values.otherStatus,'Client Refused')
})

test('Alex is head Self, head selection links once, and the shared household does not duplicate per member', () => {
  const d=example('household','cap','sample-jordan');assert.equal(d.values.head,'sample-alex');assert.equal(d.members[0].relationship,'Self')
  const blank=api.blankOperation('household','workforce');const linked=api.selectHouseholdHead(blank,'sample-alex')
  assert.equal(linked.members.length,1);assert.equal(linked.members[0].relationship,'Self')
  assert.equal(api.selectHouseholdHead(linked,'sample-alex').members.length,1)
  assert.equal(api.operationKey('household','cap','sample-alex'),api.operationKey('household','workforce','sample-jordan'))
})

test('household enrollment requires the dated head; services inherit the selected episode scope only', () => {
  const s=api.createOperationSession(), d=example('program-enrollment');d.values.scope='Household'
  const validate=client=>JSON.parse(JSON.stringify(api.validateOperation(d,'program-enrollment','cap',client,'2026-12-01',{session:{...s,clientId:client}})))
  assert.deepEqual(validate('sample-alex'),{});assert.ok(validate('sample-jordan').scope)
  const key=api.operationKey('program-enrollment','cap',s.clientId);s.drafts[key]=d
  const episode=api.enrollmentFixtures('cap',s.clientId)[0].id
  assert.equal(api.enrollmentScope(s,'cap',episode).label,'Household')
  assert.equal(api.enrollmentScope(s,'cap',api.enrollmentFixtures('cap',s.clientId)[1].id).label,'Individual')
  assert.equal(api.enrollmentScope(s,'workforce',api.enrollmentFixtures('workforce',s.clientId)[0].id).label,'Individual')
  const household=example('household');household.members[0].end='2025-12-31';s.drafts[api.operationKey('household','cap',s.clientId)]=household
  assert.ok(validate('sample-alex').scope);assert.equal(api.enrollmentScope(s,'cap',episode).label,'Household needs review')
  assert.ok(api.validateOperation(example('services'),'services','cap',s.clientId,'2026-12-01',{session:s}).episode)
  household.members[0].end='';household.members[0].start='2025-02-30';assert.ok(validate('sample-alex').scope)
  household.members[0].start='2026-01-01';household.members.push({...household.members[0],id:'duplicate-head'});assert.ok(validate('sample-alex').scope)
  household.members.pop();assert.deepEqual(validate('sample-alex'),{})
  d.values.scope='Individual';assert.deepEqual(validate('sample-alex'),{})
})
