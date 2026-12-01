import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import * as React from 'react'
import ts from 'typescript'
import * as dates from './serviceDrilldownDates.ts'

test('Date ranges include a full end day across leap days, DST and year boundaries', () => {
  for (const [startDate, endDate, toExclusive] of [
    ['2026-12-01', '2026-12-31', '2027-01-01'],
    ['2028-02-29', '2028-02-29', '2028-03-01'],
    ['2026-03-08', '2026-03-08', '2026-03-09'],
    ['2026-11-01', '2026-11-01', '2026-11-02'],
  ]) assert.deepEqual(dates.serviceDrilldownDateBounds({ startDate, endDate }), { from: startDate, toExclusive })
  assert.deepEqual(dates.defaultServiceDrilldownDates(new Date(2028, 1, 13, 12)), { startDate: '2028-02-01', endDate: '2028-02-29' })
})
test('Date validation rejects blanks, impossible dates, reversed ranges and malformed filter values', () => {
  for (const range of [
    { startDate: '', endDate: '2026-12-01' },
    { startDate: '2026-12-01', endDate: '' },
    { startDate: '2026-02-29', endDate: '2026-03-01' },
    { startDate: '2026-12-01', endDate: '2026-11-30' },
    { startDate: "2026-12-01' or true", endDate: '2026-12-31' },
  ]) {
    assert.ok(dates.serviceDrilldownDateError(range))
    assert.throws(() => dates.serviceDrilldownDateBounds(range))
  }
})

const require = createRequire(import.meta.url)
function filterHarness(value, disabled = false) {
  let draft = value
  const applied = []
  const exports = {}
  const compiled = ts.transpileModule(readFileSync(new URL('./ServiceDrilldownDateFilter.tsx', import.meta.url), 'utf8'), { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2023 } }).outputText
  new Function('require', 'exports', compiled)((name) => name === 'react' ? { ...React, useId: () => 'range', useState: () => [draft, (update) => { draft = typeof update === 'function' ? update(draft) : update }] } : name === './serviceDrilldownDates' ? dates : require(name), exports)
  return { render: () => exports.default({ value, disabled, onApply: (range) => applied.push(range) }), applied }
}
function elements(node) {
  if (Array.isArray(node)) return node.flatMap(elements)
  return React.isValidElement(node) ? [node, ...elements(node.props.children)] : []
}
test('Editing draft dates does not apply until submit, and invalid or disabled submissions cannot run', () => {
  const original = { startDate: '2026-12-01', endDate: '2026-12-31' }, harness = filterHarness(original)
  const input = (index) => elements(harness.render()).filter((element) => element.type === 'input')[index]
  input(0).props.onChange({ target: { value: '2026-11-01' } })
  input(1).props.onChange({ target: { value: '2026-11-30' } })
  assert.deepEqual(harness.applied, [])
  harness.render().props.onSubmit({ preventDefault() {} })
  assert.deepEqual(harness.applied, [{ startDate: '2026-11-01', endDate: '2026-11-30' }])
  assert.deepEqual(original, { startDate: '2026-12-01', endDate: '2026-12-31' })
  input(0).props.onChange({ target: { value: '2026-12-01' } })
  harness.render().props.onSubmit({ preventDefault() {} })
  assert.equal(harness.applied.length, 1)
  const disabled = filterHarness(original, true)
  disabled.render().props.onSubmit({ preventDefault() {} })
  assert.deepEqual(disabled.applied, [])
})
test('My Impact owns the cadence buttons and Service Drilldown no longer accepts its period', () => {
  const impact = readFileSync(new URL('./ImpactManagementPanel.tsx', import.meta.url), 'utf8')
  const drilldown = readFileSync(new URL('./ServiceDrilldownPanel.tsx', import.meta.url), 'utf8')
  const picker = impact.indexOf('aria-label="My Impact reporting period"')
  assert.ok(picker > impact.indexOf('<h2>My Impact</h2>') && picker < impact.indexOf('<ActiveClientRoster '))
  assert.doesNotMatch(impact.match(/<ServiceDrilldownPanel[^>]*\/>/)?.[0] || '', /period=/)
  assert.doesNotMatch(drilldown, /ImpactPeriod|\bperiod\b/)
  assert.match(drilldown, /<ServiceDrilldownDateFilter value=\{dateRange\} onApply=\{setDateRange\}/)
})
