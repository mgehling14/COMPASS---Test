import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import * as React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'
import * as model from './divisionImpactModel.ts'
import * as demographic from './programImpactModel.ts'
import * as callMath from './impactCallMath.ts'
const require = createRequire(import.meta.url)
function load(name, mocks = {}) {
  const exports = {}, code = ts.transpileModule(readFileSync(new URL(name, import.meta.url),'utf8'), { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2023 } }).outputText
  new Function('require','exports',code)((name) => mocks[name] || require(name), exports); return exports
}
const cohorts = load('./impactCohorts.ts', { './divisionImpactModel': model })
const service = (changes = {}) => ({ id:'s1',recordId:'SV-1',program:'REACH Center',date:'2026-12-01',serviceTime:'10:00',staff:'Alex',contactMethod:'Phone',clientId:'c1',clientRecordId:'CP-1',clientName:'Example',enrollmentId:'e1',enrollmentRecordId:'PE-1',category:'Support',service:'Counseling',minutes:60,...changes })
const client = { id:'c1',recordId:'CP-1',name:'Example',dob:'1976-12-01',gender:'Female',classifications:['Classification'],races:[],ethnicity:'',enrollments:[] }
const services = [service(),service({id:'s2',recordId:'SV-2',minutes:30}),service({id:'s3',recordId:'SV-3',program:'Autumn House',minutes:15})]
const data = { programs:['Autumn House','DV Outreach','REACH Center'],from:'2026-12-01',toExclusive:'2027-01-01',services,calls:callMath.combineImpactCalls(services,[]),clients:[client],history:{enrollments:[],services:[]} }
function elements(node) { return Array.isArray(node) ? node.flatMap(elements) : React.isValidElement(node) ? [node,...elements(node.props.children)] : [] }
test('Program bars deduplicate clients within each program and preserve fractional hours and call groups', () => {
  const rows = model.summarizeDivisionImpact({...data,services:[...services,services[0]]})
  assert.deepEqual(rows.map((r) => [r.program,r.clientsServed,r.serviceHours,r.callCount]),[['Autumn House',1,.25,0],['DV Outreach',0,0,0],['REACH Center',1,1.5,1]])
})
test('Division loader combines canonical authorized programs, clients and classification selections then requests division-wide history', async () => {
  const requests=[], history=[]
  const loader=load('./divisionImpact.ts',{
    './impactMath': {impactPeriodRange:()=>({from:data.from,toExclusive:data.toExclusive})},
    './impactLoadCache':{readSharedCachedImpact:(_cache,_key,signal,read)=>read(signal)},
    './programEnrollment':{PROGRAM_ENROLLMENT_FIELDS:[{field:'cmps_program',options:data.programs}]},
    './programImpact':{loadProgramImpact:async(scope,program,period)=>{requests.push({scope,program,period});return{services:services.filter(r=>r.program===program),calls:[],clients:[{...client,classifications:[program]}]}}},
    './impactHistory':{loadDivisionClientHistory:async(...args)=>{history.push(args);return data.history}},
  }).loadDivisionImpact
  const signal=new AbortController().signal, scope={canViewTeam:true,staffName:'Alex',authorizedPrograms:['Autumn House','REACH Center','Foreign'],allowedStaff:['Alex']}
  const result=await loader(scope,'month',signal)
  assert.deepEqual(requests.map(r=>r.program),['Autumn House','REACH Center'])
  assert.ok(requests.every(r=>r.scope.allowedStaff===undefined))
  assert.equal(result.clients.length,1); assert.deepEqual(result.clients[0].classifications,['Autumn House','REACH Center'])
  assert.deepEqual(history[0][0],['c1']); assert.equal(history[0][1],data.toExclusive)
  await assert.rejects(loader({...scope,canViewTeam:false},'month',signal),/division reporting access/)
  const before=requests.length; assert.equal((await loader({...scope,authorizedPrograms:[]},'month',signal)).services.length,0); assert.equal(requests.length,before)
})
function panel(options={},comparison='clients') {
  const key=JSON.stringify([true,data.programs.slice().sort().join('|'),data.programs.slice().sort().join('|'),'month']), states=['month',null,{key,data},null,null,comparison,''],updates=[],effects=[];let index=0
  const Component=load('./DivisionImpactPanel.tsx',{
    react:{...React,useRef:value=>({current:value}),useState:()=>{const i=index++;return[states[i],value=>updates.push({i,value})]},useMemo:read=>read(),useCallback:fn=>fn,useEffect:fn=>effects.push(fn)},
    './impactWorkbook':{exportServiceWorkbook:async()=>{}},'./divisionImpact':{loadDivisionImpact:async()=>data},'./divisionImpactModel':model,'./programImpactModel':demographic,'./impactCohorts':cohorts,
    './ImpactBars':{__esModule:true,default:load('./ImpactBars.tsx').default},'./ImpactPie':{__esModule:true,default:load('./ImpactPie.tsx').default},
    './ImpactPdfButton':{__esModule:true,default:()=>null},'./ProgramImpactDetail':{__esModule:true,default:()=>null},
  }).default
  return{tree:Component({staffName:'Alex',canViewTeam:true,authorizedPrograms:data.programs,programsLoading:false,programsError:'',...options}),updates,effects}
}
test('Division renders independent controls, requested demographics, service bars, outcomes and client cohorts',()=>{
  const h=panel(),html=renderToStaticMarkup(h.tree)
  for(const title of ['Division Summary','Clients Served by Program','Service Counts','Service Hours','Age','Gender','Client Special Classification','Services by Service Category','Services by Service','Call Outcomes','New and Continuing Clients by Program']) assert.ok(html.includes(title),title)
  assert.doesNotMatch(html,/Clients Served by Race|Clients Served by Ethnicity|Bed Nights|Group Sessions/)
  const nodes=elements(h.tree);nodes.find(n=>n.type==='button'&&n.props.children==='This Week').props.onClick();assert.deepEqual(h.updates.at(-1),{i:0,value:'week'})
  elements(panel({},'calls').tree).find(n=>n.props.title==='Calls by Program').props.onPick('REACH Center');const callPanel=panel({},'calls');elements(callPanel.tree).find(n=>n.props.title==='Calls by Program').props.onPick('REACH Center');assert.equal(callPanel.updates.at(-1).value.selection.calls[0].source,'reach-service')
  const checkbox=nodes.find(n=>n.type==='input');checkbox.props.onChange({target:{checked:false}});assert.equal(h.updates.at(-1).i,1)
})
test('Division suppresses results and loads when access is missing, loading or failed',()=>{
  for(const options of [{canViewTeam:false},{programsLoading:true},{programsError:'Denied'}]){
    const h=panel(options),before=h.updates.length;h.effects[0]();assert.equal(h.updates.length,before)
    assert.doesNotMatch(renderToStaticMarkup(h.tree),/division-impact-bars|impact-cohort-stack/)
  }
})

 test('Division Summary switches all four metrics without changing contributing record identities',()=>{
  for(const [kind,label] of [['clients','Clients Served by Program'],['services','Service Counts by Program'],['hours','Service Hours by Program'],['calls','Calls by Program']]){
    const h=panel({},kind),nodes=elements(h.tree),chart=nodes.find(n=>n.props.title===label);
    assert.ok(chart,label);chart.props.onPick('REACH Center');const selection=h.updates.at(-1).value.selection;
    assert.deepEqual((kind==='clients'?selection.clients:kind==='calls'?selection.calls:selection.services).map(r=>r.id),kind==='clients'?['c1']:kind==='calls'?[data.calls[0].id]:['s1','s2']);
    const labelButton=nodes.find(n=>n.type==='button'&&n.props.children==='Service Counts');labelButton.props.onClick();assert.deepEqual(h.updates.at(-1),{i:5,value:'services'});
    const reach=chart.props.items.find(r=>r.label==='REACH Center'),dv=chart.props.items.find(r=>r.label==='Autumn House');assert.equal(reach.color,'#008c99');assert.equal(dv.color,'#7d256e');
  }
})

test('Division demographics share a three-card row and cohorts use program-specific plum/teal, forest and lime',()=>{
 const nodes=elements(panel().tree),demographics=nodes.find(n=>n.props.className==='impact-charts impact-demographic-charts');assert.ok(demographics);assert.equal(elements(demographics).filter(n=>['Age','Gender','Client Special Classification'].includes(n.props.title)).length,3)
 const segments=nodes.filter(n=>n.type==='button'&&n.props.style&&'flex' in n.props.style)
 assert.deepEqual(segments.filter(n=>n.props['aria-label'].startsWith('REACH Center:')).map(n=>n.props.style.background),['#008c99','#096052','#bbd63d'])
 assert.deepEqual(segments.filter(n=>n.props['aria-label'].startsWith('Autumn House:')).map(n=>n.props.style.background),['#7d256e','#096052','#bbd63d'])
 for(const segment of segments)assert.ok(segment.props['data-tooltip'])
})
