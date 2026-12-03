import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import ts from 'typescript'
import * as React from 'react'
import * as access from './impactAccess.ts'
import * as calls from './impactCallMath.ts'
import * as division from './divisionImpactModel.ts'
import * as serviceModel from './serviceDrilldownModel.ts'
const require = createRequire(import.meta.url)
function load(path,mocks={}) { const exports={},code=ts.transpileModule(readFileSync(new URL(path,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2023}}).outputText;new Function('require','exports',code)(name=>mocks[name]||require(name),exports);return exports }
const cohorts=load('./impactCohorts.ts',{'./divisionImpactModel':division})
const service=(change={})=>({id:'s1',recordId:'SV-1',clientId:'c1',clientRecordId:'CP-1',clientName:'Example',program:'REACH Center',enrollmentId:'e1',enrollmentRecordId:'PE-1',date:'2026-12-01',serviceTime:'13:00',contactMethod:'Phone',category:'Support',service:'Counseling',serviceDetail:'',staff:'Alex',minutes:30,notes:'Full notes\nwith a second line',programStartDate:'2026-10-01',programEndDate:'',funder:'Grant',...change})
test('Role layouts exactly match staff, supervisor, manager, director and administrator sections',()=>{
  assert.deepEqual(access.impactSections('staff'),['my','roster','drilldown'])
  assert.deepEqual(access.impactSections('supervisor'),['my','roster','drilldown','program'])
  assert.deepEqual(access.impactSections('manager'),['program','roster','drilldown'])
  assert.deepEqual(access.impactSections('director'),['division'])
  assert.deepEqual(access.impactSections('admin'),['my','roster','drilldown','program','division'])
})
test('Supervisor rows are restricted to their staff allow-list, independently of selected filters',()=>{
  const rows=[service(),service({id:'s2',recordId:'SV-2',staff:'Other supervisor'}),service({id:'s3',recordId:'SV-3',staff:'My staff'})]
  assert.deepEqual(serviceModel.scopeServiceDrilldown(rows,{staffName:'Alex',canViewTeam:true,allowedStaff:['Alex','My staff'],programs:['REACH Center']}).map(r=>r.id),['s1','s3'])
  assert.equal(serviceModel.scopeServiceDrilldown(rows,{staffName:'Alex',canViewTeam:true,allowedStaff:[],programs:['REACH Center']}).length,0)
})
test('REACH groups exact client/date/time with formatted times normalized and preserves separate same-day calls',()=>{
  const result=calls.reachServiceCalls([service(),service({id:'s2',recordId:'SV-2',serviceTime:'1:00 PM'}),service({id:'s3',recordId:'SV-3',serviceTime:'14:00'}),service({id:'s4',recordId:'SV-4',clientId:'c2'})])
  assert.equal(result.length,3);assert.equal(result.find(r=>r.clientId==='c1'&&r.time==='13:00').services.length,2)
  const missing=calls.reachServiceCalls([service({serviceTime:''}),service({id:'s2',recordId:'SV-2',serviceTime:''})])
  assert.equal(missing.length,1);assert.equal(missing[0].missingTime,true)
})
test('Historical REACH Helpline is included only during FY 2027 while Services continue after cutoff',()=>{
  const raw=['2026-09-30','2026-10-01','2026-10-31','2026-11-01','2027-09-30','2027-10-01'].map((date,index)=>({id:`h${index}`,recordId:`HL-${index}`,clientId:'c1',program:'SV Helpline',date,contactType:'Call'}))
  const result=calls.combineImpactCalls([service({date:'2027-10-01'})],raw)
  assert.deepEqual(result.filter(r=>r.source!=='reach-service').map(r=>r.date),['2026-10-01','2026-10-31'])
  assert.ok(result.every(r=>r.program==='REACH Center'));assert.equal(result.filter(r=>r.source==='reach-service').length,1)
})
test('New November clients become continuing in December; prior-year history distinguishes New This Period from New To Division',()=>{
  const data={programs:['REACH Center'],from:'2026-12-01',toExclusive:'2027-01-01',services:['cross','nov','return','brand'].map((clientId,index)=>service({id:`s${index}`,recordId:`SV-${index}`,clientId})),calls:[],history:{enrollments:[{id:'cross',clientId:'cross',program:'REACH Center',start:'2026-09-01',end:''}],services:[{clientId:'nov',program:'REACH Center',date:'2026-11-01'},{clientId:'return',program:'Autumn House',date:'2025-01-01'}]}}
  const groups=cohorts.divisionCohorts(data)[0].groups
  assert.deepEqual(groups.map(r=>[r.label,r.clients.map(c=>c.id)]),[['Continuing',['cross','nov']],['New This Period',['return']],['New To Division',['brand']]])
  const reset=cohorts.divisionCohorts({...data,from:'2027-10-01',toExclusive:'2027-11-01',history:{...data.history,enrollments:[]}})[0].groups
  assert.ok(reset.find(g=>g.label==='New This Period').clients.some(c=>c.id==='nov'))
})
test('Excel export produces a readable workbook with complete notes, wrapped cells and safe unique staff tabs',async()=>{
  const workbook=load('./impactWorkbook.ts',{'./serviceDrilldownModel':serviceModel}),XLSX=require('xlsx'),blobs=[]
  const previousDocument=globalThis.document,previousCreate=URL.createObjectURL,previousRevoke=URL.revokeObjectURL,previousTimer=globalThis.setTimeout
  globalThis.document={createElement:()=>({click(){},remove(){}}),body:{appendChild(){}}};URL.createObjectURL=blob=>{blobs.push(blob);return'blob:test'};URL.revokeObjectURL=()=>{};globalThis.setTimeout=()=>0
  try{
    await workbook.exportServiceWorkbook([service(),service({id:'s2',recordId:'SV-2',staff:'Alex/Other'}),service({id:'s3',recordId:'SV-3',staff:'Alex:Other'})])
    const bytes=new Uint8Array(await blobs[0].arrayBuffer()),book=XLSX.read(bytes,{type:'array'})
    assert.deepEqual(book.SheetNames,['Aggregates','Alex','Alex Other','Alex Other (2)'])
    assert.equal(book.Sheets.Alex.M2.v,'Full notes\nwith a second line');assert.equal(book.Sheets.Alex.L2.v,.5)
    assert.equal(book.Sheets.Alex.M2.l,undefined)
    const zip=XLSX.CFB.read(bytes,{type:'array'}),styles=new TextDecoder().decode(XLSX.CFB.find(zip,'/xl/styles.xml').content)
    assert.match(styles,/wrapText="1"/)
    assert.deepEqual(XLSX.utils.sheet_to_json(book.Sheets.Aggregates,{header:1})[1],['Overall',3,1.5,1])
    await workbook.exportServiceWorkbook([service()], 'Program Impact.xlsx', ['Program Impact','Autumn House','2026-12-01 through 2026-12-31','All permitted staff'])
    const scopedBook=XLSX.read(new Uint8Array(await blobs[1].arrayBuffer()),{type:'array'})
    assert.deepEqual(XLSX.utils.sheet_to_json(scopedBook.Sheets.Scope,{header:1}),[['Program Impact'],['Autumn House'],['2026-12-01 through 2026-12-31'],['All permitted staff']])
    assert.equal(scopedBook.Sheets.Alex.L2.v,.5)
    await workbook.exportImpactReportWorkbook({services:[service()],clients:[{id:'c1',recordId:'CP-1',name:'Example'}],calls:[{id:'call1',recordId:'CALL-1',clientId:'c1',date:'2026-12-01',program:'REACH Center',outcomes:['Support']}],programs:['REACH Center'],from:'2026-12-01',toExclusive:'2027-01-01'},'Division Impact.xlsx',['REACH Center'],[{title:'Age',items:[{label:'Adult',value:1}]}],[{program:'REACH Center',groups:[{label:'Continuing',clients:[{recordId:'CP-1',name:'Example'}]}]}])
    const full=XLSX.read(new Uint8Array(await blobs[2].arrayBuffer()),{type:'array'})
    assert.deepEqual(full.SheetNames,['Summary','Service Categories','Services','Clients','Calls','Demographics','New and Continuing','Scope'])
    assert.equal(full.Sheets.Services.L2.v,.5);assert.equal(full.Sheets.Services.M2.v,'Full notes\nwith a second line')
    assert.equal(full.Sheets.Calls.A2.v,'CALL-1');assert.equal(full.Sheets.Demographics.C2.v,1)
    assert.deepEqual(XLSX.utils.sheet_to_json(full.Sheets.Summary,{header:1})[1],['Clients Served',1])

  }finally{globalThis.document=previousDocument;URL.createObjectURL=previousCreate;URL.revokeObjectURL=previousRevoke;globalThis.setTimeout=previousTimer}
})
test('Top fifteen bars retain all-record drilldown and staff checkbox supports multiple names',()=>{
  const Bars=load('./ImpactBars.tsx').default,items=Array.from({length:20},(_,index)=>({label:`Item ${index}`,value:index})),picked=[]
  const tree=Bars({title:'Services',items,onPick:label=>picked.push(label)})
  const elements=node=>Array.isArray(node)?node.flatMap(elements):React.isValidElement(node)?[node,...elements(node.props.children)]:[]
  const buttons=elements(tree).filter(node=>node.type==='button');assert.equal(buttons.length,16);buttons.at(-1).props.onClick();assert.deepEqual(picked,['__all__'])
  const Filter=load('./ImpactStaffFilter.tsx').default,updates=[]
  const filter=Filter({options:['Alex','Casey','Sam'],selected:['Alex'],onChange:value=>updates.push(value)}),boxes=elements(filter).filter(node=>node.type==='input')
  boxes[1].props.onChange({target:{checked:true}});assert.deepEqual(updates.at(-1),['Alex','Casey'])
})
test('Division history reads across programs for served clients and rejects archived or unrelated rows',async()=>{
  const reads=[]
  const history=load('./impactHistory.ts',{
    './programEnrollment':{PROGRAM_ENROLLMENT_FIELDS:[{field:'cmps_program',options:['Autumn House','REACH Center']}]},
    './archive':{excludeArchived:filter=>`(${filter}) and cmps_isarchived ne 125570000`},
    './impactMetrics':{readImpactRows:async(table,query)=>{reads.push({table,query});return table==='cmps_programenrollment1s' ? [
      {cmps_programenrollment1id:'e1',_cmps_clientid_value:'c1',cmps_program:125570000,cmps_servicestartdate:'2025-01-01',cmps_serviceenddate:'2025-02-01'},
      {cmps_programenrollment1id:'e2',_cmps_clientid_value:'c1',cmps_program:125570001,cmps_servicestartdate:'2026-12-01'},
      {cmps_programenrollment1id:'foreign',_cmps_clientid_value:'other',cmps_program:125570000},
      {cmps_programenrollment1id:'archived',_cmps_clientid_value:'c1',cmps_program:125570000,cmps_isarchived:125570000},
    ] : [
      {cmps_servicesid:'s1',_cmps_programenrollment_value:'e1',cmps_dateofservice:'2025-01-01'},
      {cmps_servicesid:'s2',_cmps_programenrollment_value:'e2',cmps_dateofservice:'2026-12-01'},
      {cmps_servicesid:'s3',_cmps_programenrollment_value:'foreign',cmps_dateofservice:'2024-01-01'},
      {cmps_servicesid:'s4',_cmps_programenrollment_value:'e1',cmps_dateofservice:'2024-01-01',cmps_isarchived:125570000},
    ]}},
  }).loadDivisionClientHistory
  const result=await history(['c1'],'2027-01-01',new AbortController().signal)
  assert.deepEqual(result.enrollments.map(r=>r.id),['e1','e2']);assert.deepEqual(result.services.map(r=>r.program),['Autumn House','REACH Center'])
  assert.match(reads[0].query.$filter,/cmps_program eq 125570000 or cmps_program eq 125570001/)
  assert.match(reads[1].query.$filter,/cmps_dateofservice lt 2027-01-01/)
  assert.doesNotMatch(reads[1].query.$filter,/eq foreign|eq archived/)
})
