import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import * as React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'
import * as model from './programImpactModel.ts'
import * as calls from './impactCallMath.ts'
const require = createRequire(import.meta.url)
function loadComponent(filename, mocks) {
  const exports = {}, compiled = ts.transpileModule(readFileSync(new URL(filename, import.meta.url), 'utf8'), { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2023 } }).outputText
  new Function('require', 'exports', compiled)((name) => mocks[name] || require(name), exports)
  return exports.default
}
const service = { id: 's1', recordId: 'SV-1', clientId: 'c1', clientRecordId: 'CP-1', clientName: 'Example', program: 'REACH Center', enrollmentId: 'e1', enrollmentRecordId: 'PE-1', date: '2026-11-30', category: 'Emotional Wellness & Healing', service: 'Support Groups', serviceDetail: 'RISE', minutes: 60, staff: 'Alex', notes: '' }
const client = { id: 'c1', recordId: 'CP-1', name: 'Example', dob: '2000-01-01', races: ['White'], ethnicity: 'Unknown', gender: 'Female', classifications: ['Homeless'], enrollments: [{ enrollmentId: 'e1', enrollmentRecordId: 'PE-1' }] }
const bed = { id: 'b1', recordId: 'BE-1', clientId: 'c1', clientRecordId: 'CP-1', clientName: 'Example', program: 'Autumn House', enrollmentId: 'e1', enrollmentRecordId: 'PE-1', checkIn: '2026-11-01', checkOut: '2026-11-03' }
const call = { id: 'h1', recordId: 'HL-1', clientId: 'c1', date: '2026-11-30', program: 'REACH Center', contactType: 'Phone Call' }
function panel(program = 'REACH Center', options = {}) {
  const key = JSON.stringify(['Alex', true, program, program, 'month', JSON.stringify(options.allowedStaff)])
  const data = { program, from: '2026-11-01', toExclusive: '2026-12-01', today: '2026-12-01', clients: [client], services: [{ ...service, program }], calls: [call], beds: [bed] }
  const states = [null, 'month', program, options.forceLoading ? null : { key, data }, null, null], updates = [], effects = []
  let index = 0
  const Component = loadComponent('./ProgramImpactPanel.tsx', {
    react: { ...React, useRef: (value) => ({ current: value }), useState: () => { const stateIndex = index++; return [states[stateIndex], (value) => updates.push({ stateIndex, value })] }, useMemo: (read) => read(), useCallback: (fn) => fn, useEffect: (effect) => effects.push(effect) },
    './programImpact': { loadProgramImpact: async () => data },
    './impactWorkbook': { exportServiceWorkbook: async () => {} },
    './programImpactModel': model,
    './ProgramImpactDetail': { __esModule: true, default: () => null },
    './ImpactBars': { __esModule: true, default: loadComponent('./ImpactBars.tsx', {}) },
    './ImpactStaffFilter': { __esModule: true, default: () => null },
    './ImpactPdfButton': { __esModule: true, default: () => null },
    './impactCallMath': calls,
    './ImpactPie': { __esModule: true, default: loadComponent('./ImpactPie.tsx', {}) },
  })
  return { tree: Component({ staffName: 'Alex', canViewTeam: true, authorizedPrograms: [program], programsLoading: false, programsError: '', ...options }), updates, effects }
}
function elements(node) {
  if (Array.isArray(node)) return node.flatMap(elements)
  return React.isValidElement(node) ? [node, ...elements(node.props.children)] : []
}
test('Program Impact shows four KPIs and wide service bars without beds, groups, referrals or demographics', () => {
  for (const program of ['REACH Center','DV Outreach','Autumn House']) {
    const html = renderToStaticMarkup(panel(program).tree)
    assert.match(html, /Clients Served/); assert.match(html, /Service Hours/); assert.match(html, /Number of Services/); assert.match(html, /Number of Calls/)
    assert.match(html, /division-impact-bars/); assert.match(html, /Services by Service Category/)
    assert.doesNotMatch(html, /Group Sessions|Group Hours|Referral Destinations|Bed Nights|Average Length of Stay|Clients Served by Race|Clients Served by Gender/)
  }
})

test('Aggregate and service bar clicks open their actual contributing rows; cadence changes only local period state', () => {
  const h = panel(), nodes = elements(h.tree)
  const kpi = nodes.find((node) => node.type === 'button' && node.props.className?.includes('impact-kpi'))
  kpi.props.onClick()
  assert.equal(h.updates.at(-1).value.selection.clients[0].id, 'c1')
  const chart = nodes.find((node) => node.props.title === 'Services by Service Category')
  chart.props.onPick(service.category)
  assert.deepEqual(h.updates.at(-1).value.selection.services.map((row) => row.id), ['s1'])
  const cadence = nodes.find((node) => node.type === 'button' && node.props.children === 'This Week')
  cadence.props.onClick()
  assert.deepEqual(h.updates.at(-1), { stateIndex: 1, value: 'week' })
  assert.match(renderToStaticMarkup(h.tree), /aria-label="Program Impact reporting period"/)
})

test('Program Impact is always-visible after the roster and drilldown, and is gated to managerial roles', () => {
  const h = panel(), html = renderToStaticMarkup(h.tree)
  assert.equal(h.tree.type, 'section')
  assert.equal(h.tree.props['aria-labelledby'], 'program-impact-title')
  assert.match(html, /<h2 id="program-impact-title">Program Impact<\/h2>/)
  assert.doesNotMatch(html, /<details[^>]*class="impact-section/)
  assert.match(html, /division-impact-bars/)
  const staff = panel('REACH Center', { canViewTeam: false })
  assert.equal(staff.tree, null)
  const before = staff.updates.length
  staff.effects[0]()
  assert.equal(staff.updates.length, before, 'staff must not start an automatic report load')
  const parent = readFileSync(new URL('./ImpactManagementPanel.tsx', import.meta.url), 'utf8')
  assert.ok(parent.indexOf('<ActiveClientRoster ') < parent.indexOf('<ServiceDrilldownPanel '))
  assert.ok(parent.indexOf("reportRole === 'manager'") < parent.indexOf('<ActiveClientRoster '))
  assert.match(parent, /sections.includes\('program'\)/)
  assert.match(readFileSync(new URL('../App.tsx', import.meta.url), 'utf8'), /canViewProgramImpact=\{impactReportRole !== 'staff'\}/)
})

test('Shared My Impact chart renders a full donut for one slice and dispatches click and keyboard actions', () => {
  const Pie = loadComponent('./ImpactPie.tsx', {}), picked = []
  const tree = Pie({ title: 'Services', slices: [{ label: 'Support Groups', value: 3, color: '#15766f', detail: '3 service hours' }], total: 3, valueLabel: String, onPick: (label) => picked.push(label) })
  const nodes = elements(tree), arc = nodes.find((node) => node.type === 'path')
  assert.equal((arc.props.d.match(/ A /g) || []).length, 2, 'one-slice charts need two arcs to render a full circle')
  arc.props.onClick()
  arc.props.onKeyDown({ key: 'Enter', preventDefault() {} })
  nodes.find((node) => node.type === 'button').props.onClick()
  assert.deepEqual(picked, ['Support Groups', 'Support Groups', 'Support Groups'])
  assert.match(renderToStaticMarkup(tree), /3 service hours/)
})
test('Role loading/error states hide previously loaded metrics and details', () => {
  for (const options of [{ programsLoading: true }, { programsError: 'Access failed' }]) {
    const html = renderToStaticMarkup(panel('REACH Center', options).tree)
    assert.doesNotMatch(html, /class="panel impact-kpi"|program-impact-detail-title/)
  }
})
test('Program detail links dispatch exact record identities and close only when the existing viewer permits opening', () => {
  const opened = [], closed = [], updates = []
  const SimpleTable = ({ children }) => React.createElement('table', null, children)
  const Detail = loadComponent('./ProgramImpactDetail.tsx', {
    react: { ...React, useState: () => ['', (value) => updates.push(value)], useRef: () => ({ current: null }), useEffect: () => {} },
    './SortableRecordTable': { __esModule: true, default: SimpleTable },
    './ServiceDrilldownTable': { __esModule: true, default: () => null },
  })
  const tree = Detail({ selection: { title: 'Records', clients: [client], beds: [bed], calls: [call] }, onClose: () => closed.push(true), onOpenClient: (id, record) => { opened.push(['client', id, record]); return false }, onOpenProgramEnrollment: (row) => { opened.push(['enrollment', row.enrollmentId, row.enrollmentRecordId]); return true }, onOpenBed: (row) => { opened.push(['bed', row.id, row.recordId]); return true }, onOpenHelpline: (row) => { opened.push(['call', row.id, row.recordId]); return true } })
  const nodes = elements(tree)
  for (const label of ['CP-1', 'PE-1', 'BE-1', 'HL-1']) nodes.find((node) => node.type === 'button' && node.props.children === label).props.onClick()
  assert.deepEqual(opened, [['client', 'c1', 'CP-1'], ['enrollment', 'e1', 'PE-1'], ['bed', 'b1', 'BE-1'], ['call', 'h1', 'HL-1']])
  assert.equal(closed.length, 3)
  assert.match(updates[0], /permissions/)
})

test('Program staff choices include assigned colleagues with no period activity while preserving allowed scope',()=>{
  const h=panel('Autumn House',{programStaff:{'Autumn House':['Cayla','Elle','Outside']},allowedStaff:['Alex','Cayla','Elle']}),nodes=elements(h.tree),filter=nodes.find(n=>Array.isArray(n.props.options));
  assert.deepEqual(filter.props.options,['Alex','Cayla','Elle']);assert.match(renderToStaticMarkup(h.tree),/Service Summary/);const elle=nodes.find(n=>n.type==='button'&&n.props['aria-label']==='Elle: 0 services. View records');assert.ok(elle);elle.props.onClick();assert.deepEqual(h.updates.at(-1).value.selection.services,[]);
})

test('Loading retains the period/export toolbar and reserves content height without showing stale aggregates',()=>{
 const ready=panel(),loading=panel('REACH Center',{forceLoading:true}),nodes=elements(loading.tree),toolbar=nodes.find(n=>n.props.className==='impact-filter-toolbar'),body=nodes.find(n=>n.props.className==='impact-report-body')
 assert.ok(toolbar);assert.equal(body.props.style.minHeight,400);assert.equal(body.props['aria-busy'],true)
 assert.equal(elements(toolbar).filter(n=>n.type==='button'&&['This Week','This Month','This Quarter','This Fiscal Year'].includes(n.props.children)).length,4)
 assert.equal(nodes.filter(n=>n.type==='button'&&n.props.className==='panel impact-kpi').length,0)
 const cards=elements(ready.tree).filter(n=>n.type==='button'&&n.props.className==='panel impact-kpi');assert.equal(cards.length,4)
 for(const card of cards){assert.ok(card.props['data-tooltip']);assert.equal(card.props['data-tooltip'],card.props['aria-description']);assert.doesNotMatch(card.props['data-tooltip'],/Helpline|Services form|record IDs/i)}
})
