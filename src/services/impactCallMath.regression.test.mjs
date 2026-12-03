import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import * as React from 'react'
import ts from 'typescript'
import * as calls from './impactCallMath.ts'
import * as access from './impactAccess.ts'

const service = (overrides = {}) => ({ id: 's1', recordId: 'SV-1', date: '2026-12-01', program: 'REACH Center', contactMethod: 'Phone', clientId: 'c1', clientRecordId: 'CP-1', clientName: 'Example', enrollmentId: 'e1', category: 'Resource Navigation', service: 'Support', minutes: 30, ...overrides })
test('REACH deduplicates PHONE services per client/date across staff, services and enrollments while retaining all contributing records', () => {
  const result = calls.reachServiceCalls([service(), service({ id: 's2', recordId: 'SV-2', enrollmentId: 'e2', staff: 'Other', service: 'Different' }), service({ id: 's3', recordId: 'SV-3', clientId: 'c2' }), service({ id: 's4', recordId: 'SV-4', date: '2026-12-02' })])
  assert.equal(result.length, 3)
  const firstDay = result.find((row) => row.clientId === 'c1' && row.date === '2026-12-01')
  assert.deepEqual(firstDay.services.map((row) => row.id), ['s1', 's2'])
  assert.equal(firstDay.source, 'reach-service')
  assert.equal(firstDay.clientRecordId, 'CP-1')
})
test('Only REACH phone services with a linked client/date count; numeric Phone and case variants decode correctly', () => {
  const result = calls.reachServiceCalls([service(), service({ id: 'same', recordId: 'SV-1' }), service({ id: 'case', recordId: 'SV-CASE', contactMethod: ' PHONE ', clientId: '{C1}' }), service({ id: 'raw', recordId: 'SV-RAW', contactMethod: '125570001', clientId: 'c2' }), service({ id: 'person', recordId: 'SV-PERSON', contactMethod: 'In person' }), service({ id: 'other', recordId: 'SV-OTHER', program: 'Autumn House' }), service({ id: 'unlinked', recordId: 'SV-UNLINKED', clientId: '' }), service({ id: 'undated', recordId: 'SV-UNDATED', date: '' })])
  assert.equal(result.length, 2)
  assert.equal(result.find((row) => row.clientId === 'c1').services.length, 2)
})
test('Transition-year REACH/SV Helpline rows are retained while other programs preserve distinct Helpline records', () => {
  const helpline = (overrides = {}) => ({ id: 'h1', recordId: 'HL-1', program: 'Autumn House', date: '2026-12-01', contactType: 'Phone Call', clientId: 'c1', ...overrides })
  const result = calls.combineImpactCalls([service()], [helpline(), helpline({ id: 'copy' }), helpline({ id: 'h2', recordId: 'HL-2', program: 'DV Outreach' }), helpline({ id: 'legacy', recordId: 'HL-LEGACY', program: 'SV Helpline' }), helpline({ id: 'reach', recordId: 'HL-REACH', program: 'REACH Center' }), helpline({ id: 'numeric', recordId: 'HL-RAW', program: '125570005' })])
  assert.equal(result.length, 3)
  assert.equal(result.filter((row) => row.source === 'reach-service').length, 1)
  assert.deepEqual(result.filter((row) => row.source !== 'reach-service').map((row) => row.recordId), ['HL-1', 'HL-2'])
})

const require = createRequire(import.meta.url)
function component(filename, mocks) {
  const exports = {}, code = ts.transpileModule(readFileSync(new URL(filename, import.meta.url), 'utf8'), { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2023 } }).outputText
  new Function('require', 'exports', code)((name) => mocks[name] || require(name), exports)
  return exports.default
}
function elements(node) {
  if (Array.isArray(node)) return node.flatMap(elements)
  return React.isValidElement(node) ? [node, ...elements(node.props.children)] : []
}
test('My Impact waits for enrollment links, then applies the same REACH client/date call rule without delaying service aggregates', async () => {
  const states = [], effects = []
  let stateIndex = 0, resolveLinks
  const pending = new Promise((resolve) => { resolveLinks = resolve })
  const initial = { services: [service({ clientId: '', program: '' })], calls: [{ id: 'legacy', recordId: 'HL-LEGACY', program: 'SV Helpline', date: '2026-12-01', clientId: '', contactType: 'Phone Call' }], totalHours: .5, clientsServed: 0, clientCountReady: false, callCountReady: false }
  const mocks = {
    react: { ...React, useRef: (value) => ({ current: value }), useState: (initial) => { const index = stateIndex++; states[index] = initial; return [initial, (update) => { states[index] = typeof update === 'function' ? update(states[index]) : update }] }, useEffect: (effect) => effects.push(effect), useMemo: (read) => read() },
    './impactMetrics': { loadStaffImpact: async () => initial, loadImpactEnrollmentDetails: () => pending, loadImpactClientDetails: async () => [] },
    './services': { prefetchServicesDetailRecords: () => {} }, './helpline': { prefetchHelplineDetailRecords: () => {} }, './clientProfile': { prefetchClientProfileDetailRecords: () => {} }, './impactCallMath': calls, './impactAccess': access,
  }
  for (const name of ['ActiveClientRosterPanel', 'ServiceDrilldownPanel', 'ProgramImpactPanel', 'DivisionImpactPanel', 'ImpactPie', 'ImpactCallRecords', 'ImpactPdfButton']) mocks[`./${name}`] = { __esModule: true, default: () => null }
  const Panel = component('./ImpactManagementPanel.tsx', mocks)
  Panel({ staffName: 'Alex', authorizedPrograms: ['REACH Center'], canViewProgramImpact: false })
  effects[0]()
  await Promise.resolve(); await Promise.resolve()
  assert.equal(states[1].totalHours, .5)
  assert.equal(states[1].callCountReady, false)
  resolveLinks([{ id: 'e1', clientId: 'c1', program: 'REACH Center' }])
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve()
  assert.equal(states[1].callCountReady, true)
  assert.equal(states[1].calls.length, 1)
  assert.equal(states[1].calls[0].source, 'reach-service')
  assert.equal(states[1].calls[0].services[0].id, 's1')
})
test('My Impact REACH call drilldown opens Services and never misroutes to Helpline', () => {
  const List = component('./ImpactCallRecords.tsx', {}), opened = [], closed = []
  const tree = List({ calls: calls.reachServiceCalls([service(), service({ id: 's2', recordId: 'SV-2' })]), onOpenClient: () => true, onOpenService: (row) => { opened.push(row.id); return true }, onOpenHelpline: () => { throw new Error('REACH must open Services') }, onClose: () => closed.push(true) })
  const buttons = elements(tree).filter((node) => node.type === 'button' && Array.isArray(node.props.children) && node.props.children[0] === 'Open Service ')
  assert.equal(buttons.length, 2)
  buttons.forEach((button) => button.props.onClick())
  assert.deepEqual(opened, ['s1', 's2'])
  assert.equal(closed.length, 2)
})
