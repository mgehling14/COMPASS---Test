import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import * as React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'
import * as callMath from './impactCallMath.ts'
import * as model from './divisionImpactModel.ts'

const service = (overrides = {}) => ({ id: 's1', recordId: 'SV-1', program: 'REACH Center', date: '2026-12-01', contactMethod: 'Phone', clientId: 'c1', clientRecordId: 'CP-1', clientName: 'Example', enrollmentId: 'e1', enrollmentRecordId: 'PE-1', minutes: 60, ...overrides })
const rows = [service(), service({ id: 's2', recordId: 'SV-2', minutes: 30 }), service({ id: 's3', recordId: 'SV-3', program: 'Autumn House', minutes: 15 })]
const data = { programs: ['Autumn House', 'DV Outreach', 'REACH Center'], from: '2026-12-01', toExclusive: '2027-01-01', services: rows, calls: callMath.combineImpactCalls(rows, [{ id: 'h1', recordId: 'HL-1', program: 'Autumn House', date: '2026-12-01', clientId: 'c1', contactType: 'Phone Call' }]) }
test('Division bars count distinct clients per program, exact fractional service hours, and REACH calls once per client/date', () => {
  const result = model.summarizeDivisionImpact({ ...data, services: [...rows, rows[0]] })
  assert.deepEqual(result.map((row) => [row.program, row.clientsServed, row.serviceHours, row.callCount]), [['Autumn House', 1, .25, 1], ['DV Outreach', 0, 0, 0], ['REACH Center', 1, 1.5, 1]])
  assert.equal(result[2].calls[0].services.length, 2)
  assert.equal(result[2].clients[0].enrollments.length, 1)
  assert.equal(result[0].clients[0].id, result[2].clients[0].id, 'a client is counted once in each program served')
})
function loaderHarness() {
  const reads = [], serviceScopes = []
  const mocks = {
    './impactMetrics': { readImpactRows: async (table, query) => { reads.push({ table, query }); return [
      { cmps_helplineid: 'h1', cmps_recordid: 'HL-1', cmps_program: 125570000, cmps_dateofcontact: '2026-12-01', cmps_contacttype: 125570000 },
      { cmps_helplineid: 'foreign', cmps_recordid: 'HL-OTHER', cmps_program: 125570001, cmps_dateofcontact: '2026-12-01' },
      { cmps_helplineid: 'legacy', cmps_recordid: 'HL-LEGACY', cmps_program: 125570005, cmps_dateofcontact: '2026-12-01' },
      { cmps_helplineid: 'archived', cmps_program: 125570000, cmps_isarchived: 125570000, cmps_dateofcontact: '2026-12-01' },
      { cmps_helplineid: 'outside', cmps_program: 125570000, cmps_dateofcontact: '2026-11-30' },
    ] } },
    './impactMath': { impactPeriodRange: () => ({ from: '2026-12-01', toExclusive: '2027-01-01' }) },
    './serviceDrilldown': { loadServiceDrilldown: async (scope, range) => { serviceScopes.push({ scope, range }); return rows.filter((row) => scope.programs.includes(row.program)) } },
    './impactLoadCache': { readSharedCachedImpact: (_cache, _key, signal, load) => load(signal) },
    './programEnrollment': { PROGRAM_ENROLLMENT_FIELDS: [{ field: 'cmps_program', options: ['Autumn House', 'DV Outreach', 'CAAFA Shelter', 'DVSTOP', 'Faith House', 'REACH Center'] }] },
    './helpline': { HELPLINE_PROGRAM_OPTIONS: ['Autumn House', 'DV Outreach', 'CAAFA Shelter', 'DVSTOP', 'Faith House', 'SV Helpline'], HELPLINE_CONTACT_TYPE_OPTIONS: ['Phone Call'] },
    './archive': { excludeArchived: (filter) => `(${filter}) and cmps_isarchived ne 125570000` }, './impactCallMath': callMath,
  }
  const exports = {}, code = ts.transpileModule(readFileSync(new URL('./divisionImpact.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2023 } }).outputText
  new Function('require', 'exports', code)((name) => { assert.ok(mocks[name], name); return mocks[name] }, exports)
  return { load: exports.loadDivisionImpact, reads, serviceScopes }
}
test('Division loader scopes server queries and discards foreign, archived, legacy REACH and out-of-period calls', async () => {
  const h = loaderHarness(), result = await h.load({ staffName: 'Manager', canViewTeam: true, authorizedPrograms: ['Autumn House', 'REACH Center'] }, 'month', new AbortController().signal)
  assert.deepEqual(result.programs, ['Autumn House', 'REACH Center'])
  assert.equal(result.calls.length, 2)
  assert.equal(result.calls.filter((row) => row.source === 'reach-service').length, 1)
  assert.match(h.reads[0].query.$filter, /cmps_program eq 125570000/)
  assert.doesNotMatch(h.reads[0].query.$filter, /125570005|cmps_createdby/)
  assert.match(h.reads[0].query.$filter, /cmps_dateofcontact ge 2026-12-01 and cmps_dateofcontact lt 2027-01-01/)
  assert.deepEqual(h.serviceScopes[0].scope.programs, ['Autumn House', 'REACH Center'])
})
test('REACH-only division never queries Helpline; no-access and empty scopes make no reads', async () => {
  const h = loaderHarness(), signal = new AbortController().signal
  await assert.rejects(h.load({ staffName: 'Staff', canViewTeam: false, authorizedPrograms: ['REACH Center'] }, 'month', signal), /managerial/)
  const empty = await h.load({ staffName: 'Manager', canViewTeam: true, authorizedPrograms: [] }, 'month', signal)
  assert.deepEqual(empty.programs, [])
  assert.equal(h.reads.length, 0)
  assert.equal(h.serviceScopes.length, 0)
  const reach = await h.load({ staffName: 'Manager', canViewTeam: true, authorizedPrograms: ['REACH Center'] }, 'month', signal)
  assert.equal(h.reads.length, 0)
  assert.equal(reach.calls.length, 1)
})

const require = createRequire(import.meta.url)
function panel(options = {}) {
  const programsKey = [...data.programs].sort().join('|'), key = JSON.stringify([true, programsKey, 'month'])
  const states = ['month', { key, data }, null, null], updates = [], effects = []
  let cursor = 0
  const mocks = {
    react: { ...React, useState: () => { const index = cursor++; return [states[index], (value) => updates.push({ index, value })] }, useMemo: (read) => read(), useCallback: (fn) => fn, useEffect: (effect) => effects.push(effect) },
    './divisionImpact': { loadDivisionImpact: async () => data }, './divisionImpactModel': model,
    './ProgramImpactDetail': { __esModule: true, default: () => null },
  }
  const exports = {}, code = ts.transpileModule(readFileSync(new URL('./DivisionImpactPanel.tsx', import.meta.url), 'utf8'), { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2023 } }).outputText
  new Function('require', 'exports', code)((name) => mocks[name] || require(name), exports)
  return { tree: exports.default({ staffName: 'Manager', canViewTeam: true, authorizedPrograms: data.programs, programsLoading: false, programsError: '', ...options }), updates, effects }
}
function elements(node) {
  if (Array.isArray(node)) return node.flatMap(elements)
  return React.isValidElement(node) ? [node, ...elements(node.props.children)] : []
}
test('Division is an always-visible independent section with all three program bars and the requested placement', () => {
  const h = panel(), html = renderToStaticMarkup(h.tree)
  assert.equal(h.tree.type, 'section')
  for (const title of ['Clients Served by Program', 'Service Hours by Program', 'Calls by Program']) assert.ok(html.includes(title))
  assert.match(html, /aria-label="DV Outreach: 0 calls. View records"/)
  assert.match(html, /aria-label="REACH Center: 1 calls. View records"/)
  assert.doesNotMatch(html, /<details|<summary/)
  const nodes = elements(h.tree)
  nodes.find((node) => node.props.title === 'Calls by Program').props.onPick('REACH Center')
  assert.equal(h.updates.at(-1).value.selection.calls[0].source, 'reach-service')
  nodes.find((node) => node.type === 'button' && node.props.children === 'This Week').props.onClick()
  assert.deepEqual(h.updates.at(-1), { index: 0, value: 'week' })
  const source = readFileSync(new URL('./ImpactManagementPanel.tsx', import.meta.url), 'utf8')
  assert.ok(source.indexOf('<DivisionImpactPanel ') > source.indexOf('<ProgramImpactPanel '))
})
test('Division UI hides results and prevents loads for staff, failed access and loading access', () => {
  const staff = panel({ canViewTeam: false })
  assert.equal(staff.tree, null)
  staff.effects[0]()
  assert.deepEqual(staff.updates, [])
  for (const options of [{ programsLoading: true }, { programsError: 'Unavailable' }]) assert.doesNotMatch(renderToStaticMarkup(panel(options).tree), /division-impact-bars/)
})
