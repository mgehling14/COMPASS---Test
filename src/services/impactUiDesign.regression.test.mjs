import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import React from 'react'
import ts from 'typescript'
import {impactSections} from './impactAccess.ts'
const require=createRequire(import.meta.url)
const walk=n=>Array.isArray(n)?n.flatMap(walk):React.isValidElement(n)?[n,...walk(n.props.children)]:[]
function harness(role){
  const states=[],panels=new Map();let cursor=0
  const hooks={...React,useRef:value=>({current:value}),useState(initial){const i=cursor++;if(!(i in states))states[i]=typeof initial==='function'?initial():initial;return [states[i],v=>{states[i]=typeof v==='function'?v(states[i]):v}]},useEffect(){},useMemo:fn=>fn(),useCallback:fn=>fn}
  const exports={},code=ts.transpileModule(readFileSync(new URL('./ImpactManagementPanel.tsx',import.meta.url),'utf8'),{compilerOptions:{jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2023}}).outputText
  new Function('require','exports',code)(name=>{if(name==='react')return hooks;if(name==='./impactAccess')return {impactSections};if(name.startsWith('./')){if(!panels.has(name))panels.set(name,()=>null);return {__esModule:true,default:panels.get(name)}}return require(name)},exports)
  const render=()=>{cursor=0;return exports.default({reportRole:role,staffName:'Jacey',authorizedPrograms:['Autumn House'],canViewTeamServices:role!=='staff',canViewProgramImpact:role!=='staff',programsLoading:false,programsError:''})}
  return {render,panels,states}
}
test('Role navigation mounts only its default report and does not start unopened reports',()=>{
  for(const role of ['staff','supervisor','manager','director','admin']){
    const h=harness(role),tree=h.render(),nodes=walk(tree),nav=nodes.find(n=>n.type==='nav'),names=walk(nav).filter(n=>n.type==='button').map(n=>n.props.children)
    assert.equal(names.length,impactSections(role).length)
    assert.equal(nodes.filter(n=>n.type===h.panels.get('./ActiveClientRosterPanel')).length,0)
    assert.equal(nodes.filter(n=>n.type===h.panels.get('./ServiceDrilldownPanel')).length,0)
    assert.equal(nodes.filter(n=>n.type===h.panels.get('./ProgramImpactPanel')).length,role==='manager'?1:0)
    assert.equal(nodes.filter(n=>n.type===h.panels.get('./DivisionImpactPanel')).length,role==='director'?1:0)
  }
})
test('Visited reports remain mounted behind hidden wrappers so independent filters survive navigation',()=>{
  const h=harness('manager');let tree=h.render()
  walk(tree).find(n=>n.type==='button'&&n.props.children==='Service Drilldown').props.onClick()
  tree=h.render();assert.equal(walk(tree).filter(n=>n.type===h.panels.get('./ServiceDrilldownPanel')).length,1)
  assert.equal(walk(tree).filter(n=>n.type===h.panels.get('./ProgramImpactPanel')).length,1)
  const wrappers=walk(tree).filter(n=>n.type==='div'&&'hidden' in n.props);assert.deepEqual(wrappers.map(n=>n.props.hidden),[true,false])
  walk(tree).find(n=>n.type==='button'&&n.props.children==='Program Impact').props.onClick()
  assert.deepEqual(walk(h.render()).filter(n=>n.type==='div'&&'hidden' in n.props).map(n=>n.props.hidden),[false,true])
})
test('Approved labels, scoped PDF styling and exact program colors are retained in source',()=>{
  const parent=readFileSync(new URL('./ImpactManagementPanel.tsx',import.meta.url),'utf8'),program=readFileSync(new URL('./ProgramImpactPanel.tsx',import.meta.url),'utf8'),division=readFileSync(new URL('./DivisionImpactPanel.tsx',import.meta.url),'utf8'),pdf=readFileSync(new URL('./ImpactPdfButton.tsx',import.meta.url),'utf8')
  assert.match(parent,/Domestic and Sexual Violence Services/);assert.match(program,/>Service Summary</);assert.match(division,/>Division Summary</);assert.match(division,/title="Age"/);assert.match(program,/#008c99/);assert.match(program,/#7d256e/);assert.match(pdf,/target.body.className = 'impact-management'/)
})
