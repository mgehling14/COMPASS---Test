import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import * as React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'
import * as recordSorting from './recordSorting.ts'

const require = createRequire(import.meta.url)
function loadComponent(filename, mocks) {
  const compiled = ts.transpileModule(readFileSync(new URL(filename, import.meta.url), 'utf8'), { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2023 } }).outputText
  const exports = {}
  new Function('require', 'exports', compiled)((name) => mocks[name] || require(name), exports)
  return exports.default
}
const h = React.createElement
function sorter(sort = null) {
  return loadComponent('./SortableRecordTable.tsx', { react: { ...React, useState: () => [sort, () => {}] }, './recordSorting': recordSorting })
}
function fixture(SortableRecordTable, detail) {
  return h(SortableRecordTable, { renderRowDetail: detail },
    h('thead', null, h('tr', null, h('th', null, 'Date of Service'), h('th', null, 'Service Hours'))),
    h('tbody', null, h('tr', { key: 'a', 'data-service-id': 'a' }, h('td', { 'data-sort-value': '2026-12-02' }, '12/2/2026'), h('td', { 'data-sort-value': 10 }, '10')),
      h('tr', { key: 'b', 'data-service-id': 'b' }, h('td', { 'data-sort-value': '2026-01-10' }, '1/10/2026'), h('td', { 'data-sort-value': 2 }, '2'))))
}
test('Expanded detail rows stay directly after their service when sorting by date or numeric hours', () => {
  const detail = (row) => h('tr', { key: `detail-${row.props['data-service-id']}`, 'data-detail-id': row.props['data-service-id'] }, h('td', { colSpan: 2 }, 'Notes'))
  for (const sort of [{ column: 0, direction: 'ascending' }, { column: 1, direction: 'ascending' }]) {
    const html = renderToStaticMarkup(fixture(sorter(sort), detail))
    assert.deepEqual([...html.matchAll(/data-(service|detail)-id="([ab])"/g)].map((match) => `${match[1]}-${match[2]}`), ['service-b', 'detail-b', 'service-a', 'detail-a'])
    assert.match(html, /aria-sort="ascending"/)
  }
  const html = renderToStaticMarkup(fixture(sorter({ column: 1, direction: 'descending' }), detail))
  assert.deepEqual([...html.matchAll(/data-(service|detail)-id="([ab])"/g)].map((match) => `${match[1]}-${match[2]}`), ['service-a', 'detail-a', 'service-b', 'detail-b'])
})
test('Tables without row details retain the existing order and sort controls', () => {
  const html = renderToStaticMarkup(fixture(sorter()))
  assert.deepEqual([...html.matchAll(/data-service-id="([ab])"/g)].map((match) => match[1]), ['a', 'b'])
  assert.doesNotMatch(html, /data-detail-id|renderRowDetail/)
  assert.match(html, /Sort by Date of Service/)
  assert.match(html, /Sort by Service Hours/)
})

function recordTable(openNotes = new Set()) {
  let stateIndex = 0
  const stateUpdates = []
  const component = loadComponent('./ServiceDrilldownTable.tsx', {
    react: { ...React, useState: () => [[openNotes, '', 640][stateIndex++], (value) => stateUpdates.push(value)], useId: () => 'notes', useRef: () => ({ current: null }), useEffect: () => {} },
    './SortableRecordTable': { default: sorter(), __esModule: true },
  })
  return { component, stateUpdates }
}
const service = { id: 's1', recordId: 'SV-1', staff: 'Alex', clientId: 'c1', clientRecordId: 'CP-1', clientName: 'Example Client', enrollmentId: 'e1', enrollmentRecordId: 'PE-1', program: 'DV Shelter', date: '2026-12-01', programStartDate: '2026-01-01', programEndDate: '', category: 'Housing', service: 'Shelter', serviceDetail: '', funder: 'Grant', minutes: 60, notes: 'First line\nSecond line <script>not executed</script>' }
function elements(node) {
  if (Array.isArray(node)) return node.flatMap(elements)
  if (!React.isValidElement(node)) return []
  return [node, ...elements(node.props.children)]
}
test('Record links pass the exact client, enrollment and service identities to existing viewers', () => {
  const { component } = recordTable()
  const opened = []
  const tree = component({ rows: [service], label: 'Services', onOpenClient: (...ids) => { opened.push(['client', ...ids]); return true }, onOpenProgramEnrollment: (row) => { opened.push(['enrollment', row.enrollmentId, row.enrollmentRecordId]); return true }, onOpenService: (row) => { opened.push(['service', row.id, row.recordId]); return true } })
  for (const button of elements(tree).filter((element) => element.type === 'button' && element.props.title?.startsWith('Open '))) button.props.onClick()
  assert.deepEqual(opened, [['client', 'c1', 'CP-1'], ['client', 'c1', 'CP-1'], ['enrollment', 'e1', 'PE-1'], ['service', 's1', 'SV-1']])
})
test('Notes start collapsed and expand as escaped text in a separate full-span row', () => {
  const props = { rows: [service], label: 'Services', onOpenClient: () => true, onOpenProgramEnrollment: () => true, onOpenService: () => true }
  const collapsed = recordTable().component(props)
  const collapsedHtml = renderToStaticMarkup(collapsed)
  assert.match(collapsedHtml, /Show notes/)
  assert.match(collapsedHtml, /aria-expanded="false"/)
  assert.doesNotMatch(collapsedHtml, /impact-service-note-content/)
  const expanded = recordTable(new Set(['s1'])).component(props)
  const expandedHtml = renderToStaticMarkup(expanded)
  assert.match(expandedHtml, /aria-expanded="true"/)
  assert.match(expandedHtml, /colSpan="13"/i)
  assert.match(expandedHtml, /First line\nSecond line &lt;script&gt;not executed&lt;\/script&gt;/)
  assert.match(expandedHtml, /--impact-service-viewport-width:640px/)
  assert.doesNotMatch(expandedHtml, /<script>/)
})
