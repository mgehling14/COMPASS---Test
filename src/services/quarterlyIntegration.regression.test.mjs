import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import test from 'node:test'
import { setImmediate } from 'node:timers/promises'
import { compileFunction } from 'node:vm'
import * as React from 'react'
import * as jsx from 'react/jsx-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'

const fromHere = (path) => new URL(path, import.meta.url)
const catalog = JSON.parse(readFileSync(fromHere('./reporting/legacyReportCatalog.json'), 'utf8'))
const unexpected = () => { throw new Error('Unexpected metadata read or unrelated report run') }
const legacyViews = new Set(['LegacyReportView', 'SaspMuskieReportView', 'GlendaleReportView', 'DesBosReportView'])
const legacyRunners = {
  runLegacyReport: { runLegacyReport: unexpected },
  saspMuskieReport: { runSaspMuskieReport: unexpected },
  glendaleReport: { runGlendaleReport: unexpected },
  desBosReport: { runDesBosReport: unexpected },
}

function moduleLoader({ readSnapshot = unexpected, runLegacy = unexpected, react = React, browser, DateClass = Date } = {}) {
  const cache = new Map()
  function load(url) {
    if (cache.has(url.href)) return cache.get(url.href)
    const name = url.pathname.split('/').at(-1)
    if (name === 'reportDataverse') return { loadReportSnapshot: readSnapshot, readReportSchema: unexpected }
    if (name === 'auth' || name === 'dataSourcesInfo') return {}
    if (legacyViews.has(name)) return () => null
    if (name.endsWith('.css')) return {}
    if (name.endsWith('.json')) return JSON.parse(readFileSync(url, 'utf8'))
    if (name === 'runLegacyReport') return { runLegacyReport: runLegacy }
    if (Object.hasOwn(legacyRunners, name)) return legacyRunners[name]
    const source = ['.ts', '.tsx'].map(ext => new URL(url.href + ext)).find(existsSync)
    const module = { exports: {} }
    const { outputText } = ts.transpileModule(readFileSync(source, 'utf8').replaceAll('import.meta.env', '({})'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
    })
    function require(specifier) {
      if (specifier === 'react') return react
      if (specifier === 'react/jsx-runtime') return jsx
      if (specifier === '@microsoft/power-apps/data') return { getClient: () => ({}) }
      assert.ok(specifier.startsWith('.'), `Unexpected dependency ${specifier}`)
      return load(new URL(specifier, url))
    }
    compileFunction(outputText, ['require', 'module', 'exports', 'Date', 'document', 'URL', 'setTimeout'], { filename: source.pathname })(
      require, module, module.exports, DateClass, browser?.document, browser?.URL ?? URL, browser?.setTimeout ?? setTimeout,
    )
    cache.set(url.href, module.exports)
    return module.exports
  }
  return (file) => load(fromHere('./reporting/' + file))
}

function fixture() {
  const tables = Object.fromEntries([
    'Client_Profile', 'ProgramEnrollment', 'Services', 'VOCAForm', 'BedEnrollment',
    'ShelterScreening', 'Helpline', 'Event', 'Household', 'HouseholdHistory',
    'HouseholdLinks', 'documents', 'Links',
  ].map(table => [table, []]))
  const snapshot = { tables, displayIds: {}, warnings: ['Synthetic snapshot warning'], unavailable: {}, unavailableFields: {} }
  let sequence = 0
  function row(table, fields, key = 'RecordID') {
    const id = `81234567-1234-4567-8910-${String(++sequence).padStart(12, '0')}`
    tables[table].push({ [key]: id, ...fields })
    snapshot.displayIds[id] = `${table}-${sequence}`
    return id
  }
  function enrollment(Program, ServiceStartDate, options = {}) {
    const client = row('Client_Profile', { dob: '1990-01-01', NameDataQuality: 'Full Name Reported' }, 'document_id')
    const parent = row('ProgramEnrollment', {
      Program, ServiceStartDate, ServiceEndDate: null, EnrollmentStatus: 'Enrolled', ClientType: 'Adult',
      Funder: 'DES', ProjectType: 'Emergency Shelter', ProgramType: 'Residential', ...options,
    })
    tables.documents.push({ RecordId: parent, ParentId: client })
    return parent
  }
  function service(parent, DateofService, options = {}) {
    const source = row('Services', { DateofService, Minutes: 30, Funder: 'DES', ServiceCategory: 'Intake & Discharge', Service: 'Intake', ...options })
    tables.Links.push({ LinkFromId: source, LinkToId: parent })
    return source
  }
  const faith = enrollment('Faith House', '2025-10-01')
  const reach = enrollment('REACH Center', '2025-10-01', { ProjectType: 'Services Only', ProgramType: 'Non-Residential' })
  const earlier = enrollment('Faith House', '2025-07-01', { ServiceEndDate: '2025-09-30' })
  enrollment('DV Outreach', '2025-11-01', { Funder: 'VOCA', ProjectType: 'Services Only', ProgramType: 'Non-Residential' })
  const funded = service(faith, '2025-10-01', {
    Funder: 'VOCA', Service: 'Physical Safety Planning', DirectServiceCategories: 'Information and Referral',
    InformationandReferral: '=HYPERLINK("x","y")', Minutes: null,
  })
  service(faith, '2025-12-31', { Funder: 'VOCA' })
  service(reach, '2025-10-05')
  service(earlier, '2025-07-04')
  service(faith, '2026-01-01', { Funder: 'VOCA', DirectServiceCategories: 'Information and Referral' })
  service(reach, '2026-02-01', { Funder: 'VOCA', DirectServiceCategories: 'Information and Referral' })
  return { snapshot, funded }
}

const load = moduleLoader()
const { calculateQuarterlyReport, quarterlySummaryRows } = load('quarterlyReport')
const { quarterlyPeriod } = load('quarterlyPlan')
const QuarterlyReportView = load('QuarterlyReportView').default
const formUnavailable = 'The VOCA form source was denied.'
const metric = (result, label) => result.quarterly.metrics.find(item => item.label === label).value
const agencyRow = (result, section) => result.datasets[section].rows.find(row => row.Program === 'Agency total')
const fixedDate = (now) => class extends Date {
  constructor(...args) { super(...(args.length ? args : [now])) }
  static now() { return Date.parse(now) }
}
const calculate = (family, snapshot) => calculateQuarterlyReport({
  family, snapshot, program: family === 'program-metrics' ? 'Faith House' : 'All eligible programs',
  period: quarterlyPeriod(family, 2026, family === 'program-metrics' ? 2 : 1), asOf: '2026-04-01',
}, new AbortController().signal)

test('the native quarterly result dispatches five families on a shared linked snapshot', async () => {
  const { snapshot, funded } = fixture()
  const [dv, sv, sage, voca, program] = await Promise.all(
    ['des-dv', 'des-sv', 'sage', 'voca', 'program-metrics'].map(family => calculate(family, snapshot)),
  )
  assert.deepEqual([metric(dv, 'Service records'), metric(sv, 'Service records')], [2, 1], 'DES is all-funder and program scoped')
  assert.equal(metric(dv, 'Clients counted on fiscal-year served ledger'), 1)
  assert.equal(metric(sv, 'Clients counted on fiscal-year served ledger'), 1)
  assert.equal(agencyRow(sage, 'sage-cohort').Receiving, 1)
  assert.equal(metric(sage, 'Adults receiving safety planning'), 1)
  assert.equal(agencyRow(voca, 'voca-cohort').Requesting, 2)
  assert.equal(agencyRow(voca, 'voca-cohort').Receiving, 1, 'two funded services contribute one client')
  assert.equal(metric(voca, 'VOCA-funded service records'), 2)
  assert.ok(voca.quarterly.downloads.some(download => download.rows.some(row => row.SourceID === funded && row.SourceRecordID === snapshot.displayIds[funded])))
  assert.deepEqual(program.datasets['program-clients'].rows.map(({ Clients }) => Clients), [1, 2], 'July-YTD counts the earlier Faith House client')
  assert.ok(program.quarterly.metrics.every(item => program.quarterly.downloads.some(list => list.id === item.download)))
  assert.ok(program.warnings.includes('Synthetic snapshot warning'))
})

test('a failed core Services read stays unavailable for every family with no fabricated zero result', async () => {
  const { snapshot } = fixture()
  delete snapshot.tables.Services
  snapshot.unavailable.Services = 'Services: a complete read was denied.'
  const checks = [
    ['des-dv', 'service-categories', 'Service records'],
    ['des-sv', 'service-categories', 'Service records'],
    ['sage', 'sage-cohort', 'Receiving services'],
    ['voca', 'voca-cohort', 'Receiving services'],
    ['program-metrics', 'program-services', 'Service hours'],
  ]
  for (const [family, dataset, label] of checks) {
    const result = await calculate(family, snapshot)
    assert.equal(metric(result, label), null, family)
    assert.match(result.datasets[dataset].unavailable, /complete read was denied/, family)
    assert.equal(result.datasets[dataset].rows, undefined, family)
  }
})

test('both VOCA source selections run one combined client and service report for the selected quarter', async () => {
  const { snapshot } = fixture()
  const calls = []
  const readSnapshot = async (required, mappings, signal, progress, scopes) => {
    calls.push({ required, mappings, signal, scopes })
    return snapshot
  }
  const { runQuarterlyReport } = moduleLoader({ readSnapshot, DateClass: fixedDate('2026-04-02T19:00:00Z') })('quarterlyReport')
  const mappings = {}, signal = new AbortController().signal
  const reports = ['voca-quarterly-client-data-v26-0', 'voca-quarterly-service-data-v26-0'].map(id => catalog.reports.find(report => report.id === id))
  for (const report of reports) {
    const q1 = await runQuarterlyReport(report, { Fiscal_Year: 2026, Quarter: 'Q1' }, mappings, signal, () => {})
    const q2 = await runQuarterlyReport(report, { Fiscal_Year: 2026, Quarter: 'Q2' }, mappings, signal, () => {})
    assert.equal(q1.quarterly.family, 'voca')
    assert.deepEqual([agencyRow(q1, 'voca-cohort').Receiving, agencyRow(q2, 'voca-cohort').Receiving], [1, 2])
    const totals = [q1, q2].map(result => result.datasets['voca-direct-services'].rows.find(row =>
      row.Program === 'Agency total' && row.Category === 'All classified direct services'))
    assert.deepEqual(totals.map(row => row.Occurrences), [1, 2])
  }
  assert.equal(calls.length, 4)
  for (const call of calls) {
    assert.equal(call.mappings, mappings)
    assert.equal(call.signal, signal)
    assert.ok(call.required.Services.includes('Funder'))
  }
  assert.deepEqual(calls.map(call => [call.scopes.Services.from, call.scopes.Services.toExclusive]), [
    ['2025-10-01', '2026-01-01'], ['2026-01-01', '2026-04-01'],
    ['2025-10-01', '2026-01-01'], ['2026-01-01', '2026-04-01'],
  ])
})

test('Program Metrics offers summary export, while VOCA disables only unavailable counted-row downloads', async () => {
  const { snapshot } = fixture()
  delete snapshot.tables.VOCAForm
  snapshot.unavailable.VOCAForm = formUnavailable
  const [program, voca] = await Promise.all([calculate('program-metrics', snapshot), calculate('voca', snapshot)])
  const render = (result) => renderToStaticMarkup(React.createElement(QuarterlyReportView, { result }))
  const metrics = render(program)
  assert.match(metrics, /Program Metrics · DV and SV · FY2026 Q2/)
  assert.match(metrics, /Export report CSV/)
  assert.ok(program.quarterly.downloads.some(list => list.rows.length && !list.unavailable))
  const funded = render(voca)
  assert.match(funded, /Direct services/)
  assert.match(funded, /Data quality checks/)
  assert.match(funded, /Client demographics DQ/)
  assert.match(funded, /Client services DQ/)
  assert.match(funded, /Unavailable: The VOCA form source was denied\./)
  const downloads = [...funded.matchAll(/<strong>([^<]+)<\/strong><p\b[^>]*>[^<]*<\/p><\/div><div\b[^>]*><button\b([^>]*)>[\s\S]*?<\/button><button\b([^>]*)>[\s\S]*?<\/button>/g)]
  const controls = new Map(downloads.map(([, title, view, csv]) => [title, [view, csv]]))
  assert.ok(controls.get('VOCA receiving demographics')?.every(attributes => /\bdisabled=/.test(attributes)))
  assert.ok(controls.get('VOCA direct-service records')?.every(attributes => !/\bdisabled=/.test(attributes)))
})

function hookHarness() {
  const states = [], refs = []
  let state = 0, ref = 0
  return {
    react: {
      ...React,
      useState(initial) {
        const index = state++
        if (!(index in states)) states[index] = typeof initial === 'function' ? initial() : initial
        return [states[index], next => { states[index] = typeof next === 'function' ? next(states[index]) : next }]
      },
      useMemo: callback => callback(),
      useRef(initial) { const index = ref++; return refs[index] ??= { current: initial } },
      useEffect() {},
    },
    render(Component, props) { state = 0; ref = 0; return Component(props) },
  }
}

function reportSelect(tree) {
  if (!React.isValidElement(tree)) return undefined
  if (tree.type === 'label' && tree.props.className === 'reporting-report-selector') return React.Children.toArray(tree.props.children).find(child => React.isValidElement(child) && child.type === 'select')
  return React.Children.toArray(tree.props.children).map(reportSelect).find(Boolean)
}
function button(tree, label) {
  if (!React.isValidElement(tree)) return undefined
  if (tree.type === 'button' && (tree.props['aria-label'] === label || tree.props.children === label || React.Children.toArray(tree.props.children).some(child => React.isValidElement(child) && child.props.children === label))) return tree
  return React.Children.toArray(tree.props.children).map(child => button(child, label)).find(Boolean)
}

test('the actual summary CSV keeps unavailable sections, unknown classifications and safe cell values', async () => {
  const { snapshot } = fixture()
  snapshot.unavailable.VOCAForm = formUnavailable
  const result = await calculate('voca', snapshot)
  const rows = quarterlySummaryRows(result)
  const unavailable = rows.find(row => row.Section === 'Receiving client demographics')
  assert.equal(unavailable.Status, formUnavailable)
  assert.equal(unavailable.Clients, undefined)
  const unknown = rows.find(row => row.Program === 'Agency total' && row.Category === 'Unknown / Not Reported' && row.Occurrences === 1)
  assert.ok(unknown)
  const hooks = hookHarness(), anchor = { click() {} }
  let exported
  const browser = {
    URL: { createObjectURL(blob) { exported = blob; return 'blob:verifiable-csv' }, revokeObjectURL() {} },
    document: { createElement(tag) { assert.equal(tag, 'a'); return anchor } },
    setTimeout: () => 0,
  }
  const View = moduleLoader({ react: hooks.react, browser })('QuarterlyReportView').default
  button(hooks.render(View, { result }), 'Export report CSV').props.onClick()
  const csv = await exported.text()
  assert.equal(anchor.download, 'VOCA Quarterly - 2025-10-01 to 2025-12-31-report.csv')
  assert.match(csv, /"The VOCA form source was denied\."/)
  assert.match(csv, /"Unknown \/ Not Reported"/)
  assert.ok(csv.includes(`"'=HYPERLINK(""x"",""y"")"`))
  assert.ok(!csv.includes(`"=HYPERLINK`), 'a source value must not become an active formula')
})

test('report navigation denies unauthorized use and routes a Reporting user to the unified VOCA result', async () => {
  const { snapshot } = fixture()
  let reads = 0
  const setup = { readSnapshot: async (...args) => { reads++; args[3]('Prepared report sources', 50); return snapshot }, DateClass: fixedDate('2025-11-15T19:00:00Z') }
  const Panel = moduleLoader(setup)('LegacyReportsPanel').default
  const render = props => renderToStaticMarkup(React.createElement(Panel, props))
  const denied = render({ canView: false, canManage: false })
  assert.match(denied, /Reports require the Reporting or IT Admin role/)
  assert.doesNotMatch(denied, /Quarterly report families|Choose report and parameters|VOCA Quarterly|Run report/)
  const reader = render({ canView: true, canManage: false })
  const nav = reader.match(/<nav\b[^>]*aria-label="Report selection"[^>]*>[\s\S]*?<\/nav>/)?.[0]
  assert.ok(nav)
  assert.equal((nav.match(/<select\b/g) || []).length, 1)
  assert.match(nav, /DES DV Monthly/)
  assert.match(nav, /VOCA Quarterly/)
  assert.doesNotMatch(nav, /<optgroup|Quarterly reports|Other reports| DQ/)
  assert.match(nav, /DV Shelter Exceptions/)
  assert.match(reader, /VOCA Quarterly/)
  assert.doesNotMatch(reader, /value="voca-quarterly-service-data-v26-0"|value="sage-client-dq-report-v25-0"|Report Mapping Setup/)
  assert.equal(reads, 0, 'rendering access controls never reads report records')

  const hooks = hookHarness()
  const DrivenPanel = moduleLoader({ ...setup, react: hooks.react })('LegacyReportsPanel').default
  const props = { canView: true, canManage: false }
  const navigation = hooks.render(DrivenPanel, props).props.children[0]
  reportSelect(navigation).props.onChange({ target: { value: 'voca-quarterly-client-data-v26-0' } })
  button(hooks.render(DrivenPanel, props), 'Run report').props.onClick()
  const pending = renderToStaticMarkup(hooks.render(DrivenPanel, props))
  assert.match(pending, /class="reporting-progress"/)
  assert.match(pending, /<progress[^>]*value="50"[^>]*aria-label="Report progress"/)
  assert.doesNotMatch(pending, /Building report|Loading/)
  await setImmediate()
  assert.equal(reads, 1)
  const result = renderToStaticMarkup(hooks.render(DrivenPanel, props))
  assert.match(result, /VOCA Quarterly · FY2026 Q1/)
  assert.doesNotMatch(result, /class="reporting-progress"/)
  assert.match(result, /Receiving client demographics/)
  assert.match(result, /VOCA direct services/)
})

test('monthly data quality checks inherit the completed report dates and return without a second parent run', async () => {
  const hooks = hookHarness(), calls = []
  const Panel = moduleLoader({ react: hooks.react, runLegacy: async (report, _catalog, parameters) => {
    calls.push([report.id, parameters.ReportPeriodStart, parameters.ReportPeriodEnd])
    return { generatedAt: '2026-12-02', datasets: {}, warnings: [], displayIds: {} }
  }, DateClass: fixedDate('2026-12-02T19:00:00Z') })('LegacyReportsPanel').default
  const render = () => hooks.render(Panel, { canView: true, canManage: false })
  const choose = id => reportSelect(render()).props.onChange({ target: { value: id } })
  const report = catalog.reports.find(r => r.id === 'des-dv-monthly-report-exhibit-e-v26-0')
  const check = catalog.reports.find(r => r.id === 'des-dv-client-exits-dq-exhibit-e-v25-0')
  choose(report.id)
  assert.equal(button(render(), check.title), undefined)
  button(render(), 'Run report').props.onClick()
  await setImmediate()
  assert.ok(button(render(), check.title))
  button(render(), check.title).props.onClick()
  await setImmediate()
  const detail = render()
  assert.match(renderToStaticMarkup(detail), /<fieldset disabled="" class="reporting-parameters"/)
  assert.ok(button(detail, 'Print report'))
  assert.match(renderToStaticMarkup(detail), /aria-label="Report path"/)
  assert.match(renderToStaticMarkup(detail), /class="report-action-link reporting-back"/)
  assert.doesNotMatch(renderToStaticMarkup(detail), /class="secondary reporting-back"/)
  assert.match(renderToStaticMarkup(detail), /<input type="checkbox" checked=""\/> Expand all collapsible report details/)
  button(detail, 'Back to ' + report.title).props.onClick()
  assert.match(renderToStaticMarkup(render()), /<input type="checkbox"\/> Expand all collapsible report details/)
  assert.ok(button(render(), check.title))
  assert.deepEqual(calls, [[report.id, '2026-11-01', '2026-11-30'], [check.id, '2026-11-01', '2026-11-30']])
  choose('ovw-monthly-report-exhibit-j-v26-1')
  assert.equal(button(render(), check.title), undefined)
  button(render(), 'Run report').props.onClick()
  await setImmediate()
  assert.ok(button(render(), catalog.reports.find(r => r.id === 'ovw-dq-report-v26-1').title))
  assert.equal(button(render(), check.title), undefined)
})

// These checks protect the compact summary without dropping any source measures.
test('quarterly summary shows four primary measures and retains secondary metrics and warnings', async () => {
  const { snapshot } = fixture()
  for (const family of ['des-dv', 'des-sv', 'sage', 'voca', 'program-metrics']) {
    const result = await calculate(family, snapshot)
    const html = renderToStaticMarkup(React.createElement(QuarterlyReportView, { result }))
    assert.equal((html.match(/class="quarterly-metric"/g) || []).length, Math.min(4, result.quarterly.metrics.length))
    for (const item of result.quarterly.metrics) assert.ok(html.includes(item.label.replaceAll('&', '&amp;')), item.label)
    assert.match(html, /<details class="quarterly-warnings">/)
    assert.match(html, /role="tablist"/)
    assert.match(html, /Print report/)
    if (family === 'sage') assert.match(html, /Case management hours/)
  }
})

test('printing from Services retains summary measures and suppresses duplicate cohort table', async () => {
  const { snapshot } = fixture()
  const result = await calculate('des-dv', snapshot)
  const hooks = hookHarness()
  const View = moduleLoader({ react: hooks.react })('QuarterlyReportView').default
  button(hooks.render(View, { result }), 'Services').props.onClick()
  const html = renderToStaticMarkup(hooks.render(View, { result }))
  assert.match(html, /class="quarterly-summary quarterly-hidden"/)
  assert.equal((html.match(/class="quarterly-metric"/g) || []).length, 4)
  const css = readFileSync(fromHere('./reporting/QuarterlyReports.css'), 'utf8')
  assert.match(css, /@media print[^]*?\.quarterly-summary\s*\{\s*display:block !important/)
  assert.match(css, /\.quarterly-summary-grid > div:first-child\s*\{\s*display:none/)
})

test('fiscal year is a dropdown and changing it updates the quarterly period', () => {
  const hooks = hookHarness()
  const Panel = moduleLoader({ react: hooks.react, DateClass: fixedDate('2026-12-02T19:00:00Z') })('LegacyReportsPanel').default
  const props = { canView: true, canManage: false }
  function yearSelect(tree) {
    if (!React.isValidElement(tree)) return undefined
    if (tree.type === 'select' && String(tree.props.value) === '2027') return tree
    return React.Children.toArray(tree.props.children).map(yearSelect).find(Boolean)
  }
  const initial = hooks.render(Panel, props)
  assert.match(renderToStaticMarkup(initial), /value="" selected="">Select a report/)
  assert.doesNotMatch(renderToStaticMarkup(initial), /Run report|Report parameters/)
  reportSelect(initial).props.onChange({ target: { value: catalog.reports.find(entry => entry.title.includes('Quarterly Report - Exhibit F')).id } })
  const select = yearSelect(hooks.render(Panel, props))
  assert.ok(select, 'the selected fiscal year is a native select')
  select.props.onChange({ target: { value: '2026' } })
  const html = renderToStaticMarkup(hooks.render(Panel, props))
  assert.match(html, /value="2026" selected="">FY2026/)
  assert.match(html, /10\/01\/2025/)
  assert.match(html, /12\/31\/2025/)
  assert.doesNotMatch(html, /reporting-sidebar|type="number"/)
  reportSelect(initial).props.onChange({ target: { value: 'annual-agency-demographics-dv-and-sv-v26-0' } })
  const annual = renderToStaticMarkup(hooks.render(Panel, props))
  assert.match(annual, /value="2026" selected="">FY2026/)
  assert.match(annual, /July 1 through June 30/)
})


test('cancelling a report removes its progress indicator and retains no partial result', async () => {
  const hooks = hookHarness()
  const Panel = moduleLoader({ react: hooks.react, readSnapshot: async (_required, _mappings, signal) => new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(new Error('Cancelled')), { once: true })) })('LegacyReportsPanel').default
  const props = { canView: true, canManage: false }
  reportSelect(hooks.render(Panel, props)).props.onChange({ target: { value: 'voca-quarterly-client-data-v26-0' } })
  button(hooks.render(Panel, props), 'Run report').props.onClick()
  assert.match(renderToStaticMarkup(hooks.render(Panel, props)), /aria-label="Report progress"/)
  button(hooks.render(Panel, props), 'Cancel').props.onClick()
  await setImmediate()
  const html = renderToStaticMarkup(hooks.render(Panel, props))
  assert.match(html, /Report cancelled/)
  assert.doesNotMatch(html, /class="reporting-progress"|quarterly-output/)
})

test('Program Metrics accepts a subset or all programs with one snapshot and blocks an empty selection', async () => {
  const {snapshot} = fixture()
  let reads = 0
  const hooks = hookHarness(), props = { canView: true, canManage: false }
  const Panel = moduleLoader({react: hooks.react, readSnapshot: async () => { reads++; return snapshot }})('LegacyReportsPanel').default
  const view = () => hooks.render(Panel, props)
  reportSelect(view()).props.onChange({target: {value: 'program-metrics-dv-and-sv-v26-0'}})
  function checkbox(tree, label) {
    if (!React.isValidElement(tree)) return
    const children = React.Children.toArray(tree.props.children)
    if (tree.type === 'label' && children.includes(label)) return children.find(child => child.type === 'input')
    return children.map(child => checkbox(child, label)).find(Boolean)
  }
  checkbox(view(), 'Faith House').props.onChange({target: {checked: true}})
  button(view(), 'Run report').props.onClick()
  await setImmediate()
  assert.match(renderToStaticMarkup(view()), /DVSTOP, Faith House/)
  checkbox(view(), 'All programs').props.onChange({target: {checked: true}})
  button(view(), 'Run report').props.onClick()
  await setImmediate()
  assert.match(renderToStaticMarkup(view()), / · All programs</)
  assert.equal(reads, 2)
  checkbox(view(), 'All programs').props.onChange({target: {checked: false}})
  assert.equal(button(view(), 'Run report').props.disabled, true)
})

test('every quarterly number reconciles to its scoped evidence, including zero cells', async () => {
  const { metricEvidence, sectionEvidence } = load('quarterlyEvidence')
  for (const family of ['des-dv', 'des-sv', 'sage', 'voca', 'program-metrics']) {
    const { snapshot } = fixture()
    const { quarterly } = await calculate(family, snapshot)
    function reconcile(download, value, label) {
      assert.ok(download, label)
      const total = download.rows.reduce((sum, r) => sum + Number(r.Contribution || 0), 0)
      const denominator = Number(download.rows[0]?.DistinctExitingClients || 1)
      assert.ok(Math.abs(total / denominator - value) < 1e-9, `${label}: evidence ${total / denominator} != shown ${value}`)
    }
    for (const metric of quarterly.metrics) if (metric.value != null) reconcile(metricEvidence(quarterly, metric), metric.value, family + ' ' + metric.label)
    for (const section of quarterly.sections) for (const row of section.rows) for (const col of section.columns) {
      if (col.numeric && typeof row[col.key] === 'number') reconcile(sectionEvidence(quarterly, section, row, col.key), row[col.key], [family, section.id, row.Program, col.key].join(' '))
    }
  }
})

test('quarterly detail displays readable columns and opens verified source IDs', () => {
  const hooks = hookHarness()
  const Table = moduleLoader({ react: hooks.react })('QuarterlyEvidenceTable').QuarterlyEvidenceTable
  const opened = []
  const detail = { rows: [{ ClientGUID: 'client-id', ClientRecordID: 'CP-01', EnrollmentGUID: 'enrollment-id', Program: 'Faith House', SourceID: 'source-id', SourceType: 'Services', SourceRecordID: 'SV-02', QualifyingDate: '2026-02-03', Contribution: 1, CountKey: 'internal key' }] }
  const result = { recordContext: () => ({ ClientName: 'Synthetic person', DateOfBirth: '1990-01-02', ProgramStart: '2025-10-01' }) }
  const table = hooks.render(Table, { detail, result, onOpenRecord: (source, id) => opened.push([source, id]) })
  const html = renderToStaticMarkup(table)
  assert.match(html, /Client Name/)
  assert.match(html, /Synthetic person/)
  assert.match(html, /01\/02\/1990/)
  assert.doesNotMatch(html, /internal key|ClientGUID|CountKey|PeriodStart/)
  for (const label of ['CP-01', 'Faith House', 'SV-02', '02/03/2026']) button(table, label).props.onClick()
  assert.deepEqual(opened, [['Client_Profile', 'client-id'], ['ProgramEnrollment', 'enrollment-id'], ['Services', 'source-id'], ['Services', 'source-id']])
})

test('legacy record links use the eligible source table for ambiguous identifiers', () => {
  const { reportRecordTarget } = load('reportRecordTarget')
  const id = '81234567-1234-4567-8910-000000000001'
  assert.equal(reportRecordTarget('T2_RecordID', id), undefined)
  assert.deepEqual(reportRecordTarget('T2_RecordID', id, { [id]: 'BedEnrollment' }), { source: 'BedEnrollment', id })
  assert.deepEqual(reportRecordTarget('Client_ProfileID', id), { source: 'Client_Profile', id })
  assert.equal(reportRecordTarget('svcs_RecordID', 'record unavailable'), undefined)
})

test('report selector stays simple and remembers selected periods without period shortcut buttons', () => {
  const hooks = hookHarness(), props = { canView: true, canManage: false }
  const load = moduleLoader({ react: hooks.react, DateClass: fixedDate('2026-12-02T19:00:00Z') })
  const Panel = load('LegacyReportsPanel').default
  const render = () => hooks.render(Panel, props)
  const selectReport = id => reportSelect(render()).props.onChange({ target: { value: id } })
  selectReport('des-dv-quarterly-report-exhibit-f-v26-3')
  const options = render()
  function quarterSelect(tree) {
    if (!React.isValidElement(tree)) return undefined
    if (tree.type === 'select' && tree.props.value === 'Q1') return tree
    return React.Children.toArray(tree.props.children).map(quarterSelect).find(Boolean)
  }
  quarterSelect(options).props.onChange({ target: { value: 'Q2' } })
  let html = renderToStaticMarkup(render())
  assert.match(html, /01\/01\/2027.*03\/31\/2027/)
  assert.doesNotMatch(html, /Previous quarter|Previous month|Previous fiscal year/)
  selectReport('voca-quarterly-client-data-v26-0')
  selectReport('des-dv-quarterly-report-exhibit-f-v26-3')
  assert.match(renderToStaticMarkup(render()), /01\/01\/2027.*03\/31\/2027/)
  html = renderToStaticMarkup(render().props.children[0])
  assert.match(html, /DV and SV SAGE Report/)
  assert.match(html, /ACJC CAAFA Shelter Annual Report/)
  assert.doesNotMatch(html, /Find a report|Search reports|reporting-recents/)

})

test('column labels use Title Case and preserve reporting acronyms', () => {
  const labels = moduleLoader()('reportColumnLabels')
  assert.equal(labels.reportColumnLabel('ExitStatus'), 'Exit Status')
  assert.equal(labels.reportColumnLabel('client DOB'), 'Client DOB')
  assert.equal(labels.reportColumnLabel('TANF eligibility'), 'TANF Eligibility')
  assert.equal(labels.reportColumnLabel('Reach Center'), 'REACH Center')
  assert.equal(labels.reportColumnLabel('Dvheart'), 'DVHEART')
  assert.equal(labels.reportColumnLabel('fpl'), 'FPL')
})

test('rerunning keeps the completed report visible and cancel restores that completed result', async () => {
  const hooks = hookHarness(), props = { canView: true, canManage: false }
  let calls = 0
  const Panel = moduleLoader({ react: hooks.react, runLegacy: async (_report, _catalog, _parameters, _mappings, signal) => {
    if (++calls === 1) return { generatedAt: '2026-12-02', datasets: {}, warnings: [], displayIds: {} }
    return new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(new Error('Cancelled')), { once: true }))
  } })('LegacyReportsPanel').default
  const render = () => hooks.render(Panel, props)
  reportSelect(render()).props.onChange({ target: { value: 'des-dv-monthly-report-exhibit-e-v26-0' } })
  button(render(), 'Run report').props.onClick()
  await setImmediate()
  button(render(), 'Run report').props.onClick()
  assert.match(renderToStaticMarkup(render()), /Showing the previous completed result/)
  button(render(), 'Cancel').props.onClick()
  await setImmediate()
  const html = renderToStaticMarkup(render())
  assert.match(html, /Update cancelled. Showing the previous completed report/)
  assert.doesNotMatch(html, /class="reporting-progress"/)
})


test('record review uses one download menu, compact paging and an icon close action', () => {
  const hooks = hookHarness()
  const Table = moduleLoader({ react: hooks.react })('QuarterlyEvidenceTable').QuarterlyEvidenceTable
  const detail = { title: 'Clients', rows: Array.from({ length: 101 }, (_, index) => ({ ClientRecordID: `CP-${String(index).padStart(3, '0')}`, Program: 'DVSTOP', Contribution: 1 })) }
  const result = { displayIds: {}, quarterly: { period: { start: '2026-10-01', end: '2026-12-31' } } }
  const view = () => hooks.render(Table, { detail, result })
  let html = renderToStaticMarkup(view())
  assert.equal((html.match(/class="report-download-menu"/g) || []).length, 1)
  assert.match(html, /aria-label="Download all rows"/)
  assert.doesNotMatch(html, /aria-label="Download filtered rows"/)
  assert.match(html, /class="report-page-button" aria-label="Next page"/)
  button(view(), 'Next page').props.onClick()
  assert.match(renderToStaticMarkup(view()), /Rows 101–101 of 101/)
  function search(tree) {
    if (!React.isValidElement(tree)) return undefined
    if (tree.type === 'input' && tree.props.type === 'search') return tree
    return React.Children.toArray(tree.props.children).map(search).find(Boolean)
  }
  search(view()).props.onChange({ target: { value: 'CP-001' } })
  html = renderToStaticMarkup(view())
  assert.match(html, /aria-label="Download filtered rows"/)
  assert.match(html, /1 matching records of 101 total/)
  assert.match(html, /Rows 1–1 of 1/)
  const dialogHooks = hookHarness()
  const Dialog = moduleLoader({ react: dialogHooks.react })('ReportRowsDialog').default
  let closed = false
  const dialog = dialogHooks.render(Dialog, { data: { title: 'Calculation details', rows: detail.rows }, displayIds: {}, close: () => { closed = true } })
  assert.match(renderToStaticMarkup(dialog), /class="report-close" aria-label="Close"/)
  button(dialog, 'Close').props.onClick()
  assert.equal(closed, true)
})

test('DQ cards use plain-language copy while the original calculation notes remain collapsed in details', async () => {
  const { snapshot } = fixture()
  const result = await calculate('des-dv', snapshot)
  const hooks = hookHarness()
  const View = moduleLoader({ react: hooks.react })('QuarterlyReportView').default
  const view = () => hooks.render(View, { result })
  const first = result.quarterly.downloads[0]
  const original = renderToStaticMarkup(React.createElement('p', { className: 'hint' }, first.description))
  let html = renderToStaticMarkup(view())
  assert.match(html, /Client records supporting this measure\./)
  assert.equal(html.includes(original), false, 'technical calculation notes must not appear on the default card')
  button(view(), 'View rows').props.onClick()
  html = renderToStaticMarkup(view())
  assert.match(html, /<details class="report-counting-basis"><summary>Counting basis<\/summary>/)
  assert.equal(html.includes(original), true, 'complete original calculation notes remain available inside Counting basis')
})

test('shared evidence and calculation tables mark numeric headings while keeping record IDs textual', () => {
  const rows = [{ ClientRecordID: '0002', Contribution: 2 }, { ClientRecordID: '0010', Contribution: 10 }]
  const hooks = hookHarness()
  const Evidence = moduleLoader({ react: hooks.react })('QuarterlyEvidenceTable').QuarterlyEvidenceTable
  const evidence = hooks.render(Evidence, { detail: { title: 'Services', rows }, result: { displayIds: {}, quarterly: { period: {} } } })
  const dialogHooks = hookHarness()
  const Dialog = moduleLoader({ react: dialogHooks.react })('ReportRowsDialog').default
  const dialog = dialogHooks.render(Dialog, { data: { title: 'Calculation details', rows }, displayIds: {}, close: () => {} })
  for (const tree of [evidence, dialog]) {
    const html = renderToStaticMarkup(tree)
    assert.match(html, /<th scope="col" class="report-number" aria-sort="none"><button[^>]*>Contribution/)
    assert.match(html, /<th scope="col" aria-sort="none"><button[^>]*>Client (?:Record )?ID/)
    assert.match(html, /<td class="report-number">2<\/td>/)
    assert.equal(button(tree, 'Download all rows').props.className, 'report-action report-action-link')
  }
})


test('record navigation keeps the breadcrumb icon and label in the shared compact action', () => {
  const hooks = hookHarness()
  const Dialog = moduleLoader({ react: hooks.react })('ReportRecordDialog').default
  let closed = false
  const view = hooks.render(Dialog, { id: 'example', close: () => { closed = true } })
  const back = button(view, 'Back to records')
  assert.equal(back.props.className, 'report-action report-action-link report-record-back')
  assert.match(renderToStaticMarkup(back), /class="report-action-icon"[\s\S]*<span>Records<\/span>/)
  back.props.onClick()
  assert.equal(closed, true)
})


test('legacy calculation column toggle uses the same inline icon action as other drilldown tools', () => {
  const hooks = hookHarness()
  const Dialog = moduleLoader({ react: hooks.react })('ReportRowsDialog').default
  const row = Object.fromEntries(Array.from({ length: 13 }, (_, index) => ['Field' + index, 'Value']))
  const view = hooks.render(Dialog, { data: { title: 'Calculation details', rows: [row] }, displayIds: {}, close: () => {} })
  const toggle = button(view, 'All 13 columns')
  assert.equal(toggle.props.className, 'report-action report-action-link report-column-toggle')
  assert.equal(toggle.props['aria-expanded'], false)
  toggle.props.onClick()
  const expanded = hooks.render(Dialog, { data: { title: 'Calculation details', rows: [row] }, displayIds: {}, close: () => {} })
  assert.equal(button(expanded, 'Key columns').props['aria-expanded'], true)
})


test('Escape closes only an open export menu and returns focus to its summary', () => {
  function menu(tree) {
    if (!React.isValidElement(tree)) return undefined
    if (tree.type === 'details' && tree.props.className === 'report-download-menu') return tree
    return React.Children.toArray(tree.props.children).map(menu).find(Boolean)
  }
  const evidenceHooks = hookHarness()
  const Evidence = moduleLoader({ react: evidenceHooks.react })('QuarterlyEvidenceTable').QuarterlyEvidenceTable
  const evidence = evidenceHooks.render(Evidence, { detail: { title: 'Services', rows: [{ Contribution: 1 }] }, result: { displayIds: {}, quarterly: { period: {} } } })
  const dialogHooks = hookHarness()
  const Dialog = moduleLoader({ react: dialogHooks.react })('ReportRowsDialog').default
  const dialog = dialogHooks.render(Dialog, { data: { title: 'Calculation details', rows: [{ Contribution: 1 }] }, displayIds: {}, close: () => { throw new Error('The parent dialog must stay open') } })
  for (const tree of [evidence, dialog]) {
    const calls = []
    const target = { open: true, querySelector: selector => { assert.equal(selector, 'summary'); return { focus: () => calls.push('focus') } } }
    const handler = menu(tree).props.onKeyDown
    handler({ key: 'Escape', currentTarget: target, preventDefault: () => calls.push('prevent'), stopPropagation: () => calls.push('stop') })
    assert.equal(target.open, false)
    assert.deepEqual(calls, ['prevent', 'stop', 'focus'])
    target.open = true
    handler({ key: 'Enter', currentTarget: target, preventDefault: () => { throw new Error('Unrelated key consumed') }, stopPropagation: () => { throw new Error('Unrelated key stopped') } })
    assert.equal(target.open, true)
  }
})
