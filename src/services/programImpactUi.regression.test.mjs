import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import * as React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'
import * as model from './programImpactModel.ts'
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
  const key = JSON.stringify(['Alex', true, program, program, 'month'])
  const data = { program, from: '2026-11-01', toExclusive: '2026-12-01', today: '2026-12-01', clients: [client], services: [{ ...service, program }], calls: [call], beds: [bed] }
  const states = ['month', program, { key, data }, null, null], updates = [], effects = []
  let index = 0
  const Component = loadComponent('./ProgramImpactPanel.tsx', {
    react: { ...React, useState: () => { const stateIndex = index++; return [states[stateIndex], (value) => updates.push({ stateIndex, value })] }, useMemo: (read) => read(), useCallback: (fn) => fn, useEffect: (effect) => effects.push(effect) },
    './programImpact': { loadProgramImpact: async () => data },
    './programImpactModel': model,
    './ProgramImpactDetail': { __esModule: true, default: () => null },
    './ImpactPie': { __esModule: true, default: loadComponent('./ImpactPie.tsx', {}) },
  })
  return { tree: Component({ staffName: 'Alex', canViewTeam: true, authorizedPrograms: [program], programsLoading: false, programsError: '', ...options }), updates, effects }
}
function elements(node) {
  if (Array.isArray(node)) return node.flatMap(elements)
  return React.isValidElement(node) ? [node, ...elements(node.props.children)] : []
}
test('Program-specific KPI visibility includes beds for shelter, referrals for Outreach and referrals/groups for REACH', () => {
  const reach = renderToStaticMarkup(panel().tree)
  assert.match(reach, /Group Sessions/)
  assert.match(reach, /Group Hours/)
  assert.match(reach, /Referral Destinations/)
  assert.doesNotMatch(reach, /<span>Bed Nights|<span>Average Length of Stay/)
  const outreach = renderToStaticMarkup(panel('DV Outreach').tree)
  assert.match(outreach, /Referral Destinations/)
  assert.doesNotMatch(outreach, /Group Sessions|<span>Bed Nights|<span>Average Length of Stay/)
  const shelter = renderToStaticMarkup(panel('Autumn House').tree)
  assert.match(shelter, /<span>Bed Nights/)
  assert.match(shelter, /<span>Average Length of Stay/)
  assert.doesNotMatch(shelter, /Referral Destinations|Group Sessions/)
})
test('Aggregate and demographic clicks open their actual contributing rows; cadence changes only local period state', () => {
  const h = panel(), nodes = elements(h.tree)
  const kpi = nodes.find((node) => node.type === 'button' && node.props.className?.includes('impact-kpi'))
  kpi.props.onClick()
  assert.equal(h.updates.at(-1).value.selection.clients[0].id, 'c1')
  const chart = nodes.find((node) => node.props.title === 'Clients Served by Race')
  chart.props.onPick('White')
  assert.deepEqual(h.updates.at(-1).value.selection.clients.map((row) => row.id), ['c1'])
  const cadence = nodes.find((node) => node.type === 'button' && node.props.children === 'This Week')
  cadence.props.onClick()
  assert.deepEqual(h.updates.at(-1), { stateIndex: 0, value: 'week' })
  assert.match(renderToStaticMarkup(h.tree), /aria-label="Program Impact reporting period"/)
})

test('Program Impact is always-visible after the roster and drilldown, and is gated to managerial roles', () => {
  const h = panel(), html = renderToStaticMarkup(h.tree)
  assert.equal(h.tree.type, 'section')
  assert.equal(h.tree.props['aria-labelledby'], 'program-impact-title')
  assert.match(html, /<h2 id="program-impact-title">Program Impact<\/h2>/)
  assert.doesNotMatch(html, /<details|<summary/)
  assert.match(html, /impact-pie/)
  const staff = panel('REACH Center', { canViewTeam: false })
  assert.equal(staff.tree, null)
  const before = staff.updates.length
  staff.effects[0]()
  assert.equal(staff.updates.length, before, 'staff must not start an automatic report load')
  const parent = readFileSync(new URL('./ImpactManagementPanel.tsx', import.meta.url), 'utf8')
  assert.ok(parent.indexOf('<ActiveClientRoster ') < parent.indexOf('<ServiceDrilldownPanel '))
  assert.ok(parent.indexOf('<ServiceDrilldownPanel ') < parent.indexOf('<ProgramImpactPanel '))
  assert.match(parent, /canViewProgramImpact \? <ProgramImpactPanel/)
  assert.match(readFileSync(new URL('../App.tsx', import.meta.url), 'utf8'), /canViewProgramImpact=\{canViewStaffApprovals \|\| canAccessRoleAdmin\}/)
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
