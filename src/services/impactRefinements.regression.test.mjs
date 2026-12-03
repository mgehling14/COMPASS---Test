import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import ts from 'typescript'
import * as eligibility from './reporting/reportEligibility.ts'
import * as math from './impactMath.ts'
import * as callMath from './impactCallMath.ts'
import * as dates from './serviceDrilldownDates.ts'
import * as serviceModel from './serviceDrilldownModel.ts'
import * as programModel from './programImpactModel.ts'
const excludeArchived=filter=>`(${filter}) and (cmps_isarchived ne 125570000 or cmps_isarchived eq null)`
const require=createRequire(import.meta.url)
function load(name,mocks){const exports={},code=ts.transpileModule(readFileSync(new URL(name,import.meta.url),'utf8').replaceAll('import.meta.env','({})'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2023}}).outputText;new Function('require','exports',code)(name=>{if(name in mocks)return mocks[name];return require(name)},exports);return exports}
const enrollment=(id,client)=>({cmps_programenrollment1id:id,cmps_recordid:id,cmps_program:125570000,_cmps_clientid_value:client,cmps_servicestartdate:'2026-10-01',cmps_serviceenddate:null,cmps_staffassigned:'Alex'})
const rawService=(id,enrollment,minutes)=>({cmps_servicesid:id,cmps_recordid:id,cmps_dateofservice:'2026-10-15',cmps_createdby:'Alex',_cmps_programenrollment_value:enrollment,cmps_minutes:minutes,cmps_servicecategory:'Support',cmps_service:'Safety Planning'})
const tables={cmps_programenrollment1s:[enrollment('e-real','c-real'),enrollment('e-test','c-test'),enrollment('e-prefix','c-prefix')],cmps_serviceses:[rawService('s-real','e-real',30),rawService('s-test','e-test',240),rawService('s-prefix','e-prefix',15)],cmps_clientprofiles:[{cmps_clientprofileid:'c-call-only',cmps_recordid:'CP-4',cmps_lastname:'Test'},{cmps_clientprofileid:'c-real',cmps_recordid:'CP-1',cmps_name:'Test',cmps_lastname:'Smith'},{cmps_clientprofileid:'c-test',cmps_recordid:'CP-2',cmps_name:'Example',cmps_lastname:' TEST ',cmps_excludefromreports:125570001},{cmps_clientprofileid:'c-prefix',cmps_recordid:'CP-3',cmps_name:'Example',cmps_lastname:'Testerman'}],cmps_helplines:[{cmps_helplineid:'call-only-test',cmps_recordid:'HL-4',_cmps_cpid_value:'c-call-only',cmps_createdby:'Alex',cmps_program:'Autumn House',cmps_dateofcontact:'2026-10-15'},{cmps_helplineid:'call-real',cmps_recordid:'HL-1',_cmps_cpid_value:'c-real',cmps_createdby:'Alex',cmps_program:'Autumn House',cmps_dateofcontact:'2026-10-15'},{cmps_helplineid:'call-test',cmps_recordid:'HL-2',_cmps_cpid_value:'c-test',cmps_createdby:'Alex',cmps_program:'Autumn House',cmps_dateofcontact:'2026-10-15'}],cmps_bedenrollments:[]}
const reads=[]
const paging={readDataverseRecordPages:async(_org,table,query)=>{reads.push({table,query});return tables[table]||[]}}
const cache={readSharedCachedImpact:(_c,_k,signal,fn)=>fn(signal),readCachedImpact:(_c,_k,_s,fn)=>fn()}
const sdk={'@microsoft/power-apps/data':{getClient:()=>({})},'../../.power/schemas/appschemas/dataSourcesInfo':{dataSourcesInfo:{}},'./auth':{getAuthToken:()=>''},'./dataverseRecordPages':paging,'./impactLoadCache':cache,'./archive':{excludeArchived},'./reporting/reportEligibility':eligibility}
const metrics=load('./impactMetrics.ts',{...sdk,'./impactMath':{...math,impactPeriodRange:()=>({from:'2026-10-01',toExclusive:'2026-11-01'})}})
test('My Impact excludes exact-Test clients and their hours/calls before publishing totals, while keeping Test first names and Testerman',async()=>{
 const result=await metrics.loadStaffImpact('Alex','month',new AbortController().signal)
 assert.deepEqual(result.services.map(r=>r.id),['s-real','s-prefix']);assert.equal(result.totalHours,.75);assert.deepEqual(result.calls.map(r=>r.id),['call-real'])
 assert.ok(reads.some(r=>r.table==='cmps_clientprofiles'&&r.query.$select.includes('cmps_lastname')&&r.query.$filter.includes('c-call-only')))
})
const fields={PROGRAM_ENROLLMENT_FIELDS:[{field:'cmps_program',options:['Autumn House']},{field:'cmps_clientspecialclassification1',options:[]}]}
const serviceOptions={SERVICE_CATEGORY_OPTIONS:[],SERVICE_OPTIONS:[],SERVICE_ADDITIONAL_DETAIL_CHOICES:[],FUNDER_OPTIONS:[],WHERE_DID_YOU_REFER_OPTIONS:[],MEETING_MODE_OPTIONS:[]}
const drilldown=load('./serviceDrilldown.ts',{'./impactMetrics':metrics,'./impactLoadCache':cache,'./archive':{excludeArchived},'./programEnrollment':fields,'./services':serviceOptions,'./serviceDrilldownDates':dates,'./serviceDrilldownModel':serviceModel})
test('Service Drilldown removes Test activity from grouped records and exports',async()=>{
 const result=await drilldown.loadServiceDrilldown({staffName:'Alex',canViewTeam:true,programs:['Autumn House']},{startDate:'2026-10-01',endDate:'2026-10-31'},new AbortController().signal)
 assert.deepEqual(result.map(r=>r.id),['s-real','s-prefix']);assert.equal(serviceModel.summarizeServiceDrilldown(result).hours,.75)
})
const program=load('./programImpact.ts',{'./reporting/reportEligibility':eligibility,'./impactMetrics':{readImpactRows:async(table)=>tables[table]||[]},'./impactMath':{impactPeriodRange:()=>({from:'2026-10-01',toExclusive:'2026-11-01'})},'./impactLoadCache':cache,'./serviceDrilldown':{loadServiceDrilldown:async()=>tables.cmps_serviceses.map(row=>({id:row.cmps_servicesid,recordId:row.cmps_recordid,staff:'Alex',date:'2026-10-15',program:'Autumn House',clientId:row._cmps_programenrollment_value.replace('e-','c-'),enrollmentId:row._cmps_programenrollment_value,category:'Support',service:'Safety Planning',minutes:row.cmps_minutes}))},'./archive':{excludeArchived},'./programEnrollment':fields,'./clientProfile':{CLIENT_PROFILE_FIELDS:[]},'./helpline':{HELPLINE_PROGRAM_OPTIONS:['Autumn House'],HELPLINE_CONTACT_TYPE_OPTIONS:[],HELPLINE_CALLOUTCOME_OPTIONS:[]},'./impactCallMath':callMath,'./programImpactModel':programModel})
test('Program and Division source reports exclude Test clients even when raw child services are supplied, including call-only profile resolution',async()=>{
 const result=await program.loadProgramImpact({staffName:'Alex',canViewTeam:true,authorizedPrograms:['Autumn House']},'Autumn House','month',new AbortController().signal)
 assert.deepEqual(result.services.map(r=>r.id),['s-real','s-prefix']);assert.deepEqual(result.clients.map(r=>r.id),['c-real','c-prefix']);assert.deepEqual(result.calls.map(r=>r.id),['call-real'])
})
const roster=load('./activeClientRoster.ts',{...sdk,'./programEnrollment':fields,'./services':serviceOptions})
test('Active roster excludes Test profiles without affecting real clients whose first name is Test',async()=>{
 const result=await roster.loadActiveClientRoster(['Autumn House'],new AbortController().signal)
 assert.deepEqual(result.map(r=>r.clientId),['c-prefix','c-real'])
})
test('REACH historical calls include Oct 1 and Oct 31, exclude Sep 30 and Nov 1, while PHONE services continue afterward',()=>{
 const helpline=['2026-09-30','2026-10-01','2026-10-31','2026-11-01'].map((date,i)=>({id:'h'+i,recordId:'HL'+i,date,program:'SV Helpline',clientId:'c1'}))
 const service={id:'s1',recordId:'SV1',date:'2026-11-01',program:'REACH Center',clientId:'c1',contactMethod:'Phone',serviceTime:'10:00',service:'Safety Planning'}
 const result=callMath.combineImpactCalls([service],helpline)
 assert.deepEqual(result.filter(r=>r.source!=='reach-service').map(r=>r.date),['2026-10-01','2026-10-31']);assert.equal(result.filter(r=>r.source==='reach-service').length,1)
})

test('Service summaries count distinct clients independently in each category',()=>{
 const rows=[{id:'s1',recordId:'S1',clientId:'c1',minutes:30},{id:'s2',recordId:'S2',clientId:'c1',minutes:15},{id:'s3',recordId:'S3',clientId:'c2',minutes:15}]
 const result=programModel.serviceBreakdown(rows,()=> 'Support')[0];assert.equal(result.value,3);assert.equal(result.hours,1);assert.equal(result.clients,2)
})
