import { getClient } from '@microsoft/power-apps/data'
import { dataSourcesInfo } from '../../../.power/schemas/appschemas/dataSourcesInfo'
import { ensureAuthToken, getAuthToken } from '../auth'
import { readDataverseRecordPages } from '../dataverseRecordPages'
import { DEFAULT_REPORT_MAPPINGS, legacyDemographicLabel, legacyLabel, mappingField, type ReportMappings } from './reportMappings'
import type { ReportRow } from './reportTypes'
import { PROFILE_REPORT_LAST_NAME_COLUMN, PROFILE_REPORT_EXCLUSION_COLUMN, REPORT_ARCHIVE_COLUMN, profileReportExclusionFilter, profileIsExcludedFromReports, reportArchiveFilter, reportRowIsArchived } from './reportEligibility'

export type ReportSchema = { LogicalName: string; PrimaryIdAttribute: string; Attributes: Array<{ LogicalName: string; AttributeType: string; AttributeTypeName?: { Value: string } }> }
export type ReportSnapshot = { tables: Record<string, ReportRow[]>; unavailable: Record<string, string>; unavailableFields?: Record<string, string>; recordSources?: Record<string, string>; displayIds: Record<string, string>; warnings: string[] }
export type ReportDateScope = { startField: string; endField?: string; from?: string; toExclusive: string }
const dataClient = getClient(dataSourcesInfo as any)
const organization = () => String(import.meta.env.VITE_DATAVERSE_ORG_URL || 'https://org1f466e4e.crm.dynamics.com').trim().replace(/\/+$/, '')
const local = () => typeof window !== 'undefined' && ['localhost', '127.0.0.1'].includes(window.location.hostname)
const cleanGuid = (value: unknown) => String(value || '').replace(/[{}]/g, '').trim().toLowerCase()
const GUID = /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i
const IDENTIFIER = /^[a-z][a-z\d_]*$/i
const FORMATTED_VALUE = '@OData.Community.Display.V1.FormattedValue'
const FUNDER_LOOKUP = 'cmps_funder1'
const FUNDER_REFERENCE = '_cmps_funder1_value'
const FUNDER_TABLE = 'cmps_funders'
const payloadRows = (payload: any): ReportRow[] => { const rows = Array.isArray(payload) ? payload : payload?.value; if (!Array.isArray(rows)) throw new Error('Dataverse returned an invalid report page.'); return rows }
async function read(table: string, parameters: Record<string, unknown>, signal: AbortSignal, override = '', formattedValues = true): Promise<any> {
  signal.throwIfAborted()
  const metadata = table.startsWith('EntityDefinitions'), prefer = metadata ? 'odata.include-annotations="*"' : formattedValues ? 'odata.maxpagesize=5000,odata.include-annotations="OData.Community.Display.V1.FormattedValue"' : 'odata.maxpagesize=5000'
  if (!local()) {
    const token = getAuthToken(), response = await dataClient.executeAsync<any, any>({ connectorOperation: { tableName: 'commondataserviceforapps', operationName: parameters.next ? 'GetNextPageWithOrganization' : 'ListRecordsWithOrganization', parameters: { organization: organization(), entityName: table, accept: 'application/json', prefer, ...parameters, ...(token ? { token } : {}) } } } as any)
    signal.throwIfAborted()
    if (!response?.success) throw new Error(`${table}: ${typeof response?.error === 'string' ? response.error : response?.error?.message || 'Report read failed.'}`)
    return response.data
  }
  const token = await ensureAuthToken()
  if (!token) throw new Error('Dataverse sign-in is required.')
  const url = new URL(override || `${organization()}/api/data/v9.2/${table}`)
  for (const [key, value] of Object.entries(parameters)) if (key.startsWith('$')) url.searchParams.set(key, String(value))
  const response = await fetch(url.href, { signal, credentials: 'include', headers: { Accept: 'application/json', Authorization: `Bearer ${token}`, Prefer: prefer, 'OData-Version': '4.0', 'OData-MaxVersion': '4.0' } })
  if (!response.ok) throw new Error(`${table}: ${await response.text()}`)
  return response.json()
}
export async function readReportSchema(alias: string, signal: AbortSignal): Promise<ReportSchema> {
  if (!IDENTIFIER.test(alias)) throw new Error('Invalid reporting table alias.')
  const rows = payloadRows(await read('EntityDefinitions', { '$filter': `EntitySetName eq '${alias}'`, '$select': 'LogicalName,PrimaryIdAttribute', '$expand': 'Attributes($select=LogicalName,AttributeType,AttributeTypeName)' }, signal))
  const schema = rows[0] as unknown as ReportSchema
  if (rows.length !== 1 || !IDENTIFIER.test(schema.PrimaryIdAttribute || '') || !IDENTIFIER.test(schema.LogicalName || '') || !Array.isArray(schema.Attributes)) throw new Error(`Cannot verify schema for ${alias}.`)
  return schema
}
async function checkLookup(schema: ReportSchema, field: string, targetAlias: string, signal: AbortSignal, readSchema = readReportSchema): Promise<ReportSchema> {
  if (!IDENTIFIER.test(field) || schema.Attributes.find((attribute) => attribute.LogicalName === field)?.AttributeType !== 'Lookup') throw new Error(`Unverified lookup ${field}.`)
  const target = await readSchema(targetAlias, signal)
  const rows = payloadRows(await read(`EntityDefinitions(LogicalName='${schema.LogicalName}')/Attributes/Microsoft.Dynamics.CRM.LookupAttributeMetadata`, { '$select': 'LogicalName,Targets', '$filter': `LogicalName eq '${field}'` }, signal))
  if (rows.length !== 1 || !(rows[0].Targets as string[])?.includes(target.LogicalName)) throw new Error(`${field} does not target ${targetAlias}.`)
  return target
}
function funderSourceColumns(schema: ReportSchema): string[] {
  if (!schema.Attributes.some((attribute) => attribute.LogicalName === FUNDER_LOOKUP && attribute.AttributeType === 'Lookup')) throw new Error(`Unverified lookup ${FUNDER_LOOKUP}.`)
  return schema.Attributes.some((attribute) => attribute.LogicalName === 'cmps_funder' && attribute.AttributeType === 'Picklist') ? [FUNDER_LOOKUP, 'cmps_funder'] : [FUNDER_LOOKUP]
}
function funderDisplayName(value: unknown): string {
  return typeof value === 'string' && !GUID.test(cleanGuid(value)) ? value.trim() : ''
}
function funderAnnotation(row: ReportRow): string {
  return funderDisplayName(row[`${FUNDER_REFERENCE}${FORMATTED_VALUE}`]) || funderDisplayName(row[`${FUNDER_LOOKUP}${FORMATTED_VALUE}`])
}
async function readFunderLabels(schema: ReportSchema, signal: AbortSignal): Promise<Map<string, string>> {
  if (schema.LogicalName !== 'cmps_funder' || schema.PrimaryIdAttribute !== 'cmps_funderid' || !schema.Attributes.some((attribute) => attribute.LogicalName === 'cmps_name' && attribute.AttributeType === 'String')) throw new Error(`Cannot verify cmps_name in ${FUNDER_TABLE} metadata.`)
  const id = schema.PrimaryIdAttribute
  // Historical enrollments can reference inactive funders.
  // deferred(funder directory exceeds one normal page, filter by distinct requested lookup IDs)
  const records = await readDataverseRecordPages(organization(), FUNDER_TABLE, { '$select': `${id},cmps_name`, '$orderby': `${id} asc` }, !local(), (parameters, url) => read(FUNDER_TABLE, parameters, signal, url))
  const names = new Map<string, string>()
  for (const row of records) {
    const guid = cleanGuid(row[id])
    if (!GUID.test(guid) || names.has(guid)) throw new Error(`${FUNDER_TABLE} returned an invalid or repeated row; funder labels could not be verified.`)
    names.set(guid, funderDisplayName(row.cmps_name))
  }
  return names
}
async function choices(schema: ReportSchema, fields: string[], signal: AbortSignal): Promise<Record<string, Record<string, string>>> {
  const options: Record<string, Record<string, string>> = {}
  for (const [kind, columns] of [['Picklist', fields.filter((field) => schema.Attributes.find((attribute) => attribute.LogicalName === field)?.AttributeType === 'Picklist')], ['MultiSelectPicklist', fields.filter((field) => schema.Attributes.find((attribute) => attribute.LogicalName === field)?.AttributeTypeName?.Value === 'MultiSelectPicklistType')]] as const) {
    if (!columns.length) continue
    const metadata = payloadRows(await read(`EntityDefinitions(LogicalName='${schema.LogicalName}')/Attributes/Microsoft.Dynamics.CRM.${kind}AttributeMetadata`, { '$select': 'LogicalName', '$filter': columns.map((column) => `LogicalName eq '${column}'`).join(' or '), '$expand': 'OptionSet,GlobalOptionSet' }, signal))
    for (const attribute of metadata) {
      const entries = (attribute.OptionSet as any)?.Options || (attribute.GlobalOptionSet as any)?.Options
      if (!Array.isArray(entries)) continue
      options[String(attribute.LogicalName)] = Object.fromEntries(entries.map((entry) => [String(entry.Value), entry.Label?.LocalizedLabels?.find((label: any) => label.LanguageCode === 1033)?.Label || entry.Label?.UserLocalizedLabel?.Label || '']))
    }
  }
  return options
}
// A missing relationship or choice definition falls back to the full authorized read.
async function enrollmentProgramFilter(schema: ReportSchema, lookup: string, enrollment: ReportSchema, field: string, accepts: (label: string) => boolean, signal: AbortSignal): Promise<string> {
  if (enrollment.Attributes.find(a => a.LogicalName === field)?.AttributeType !== 'Picklist') return ''
  try {
    const [relationships, labels] = await Promise.all([
      read(`EntityDefinitions(LogicalName='${schema.LogicalName}')/ManyToOneRelationships`, { '$filter': `ReferencingAttribute eq '${lookup}' and ReferencedEntity eq '${enrollment.LogicalName}'`, '$select': 'ReferencingEntityNavigationPropertyName' }, signal),
      choices(enrollment, [field], signal),
    ])
    const relationshipsFound = payloadRows(relationships)
    const navigation = String(relationshipsFound[0]?.ReferencingEntityNavigationPropertyName || '')
    if (relationshipsFound.length !== 1 || !IDENTIFIER.test(navigation)) return ''
    const codes = Object.entries(labels[field] || {}).filter(([, label]) => accepts(legacyLabel(label))).map(([code]) => code)
    if (!codes.length || codes.some(code => !/^-?\d+$/.test(code))) return ''
    // Retain unlinked records for the report's missing-link diagnostics.
    return `(_${lookup}_value eq null or ${navigation}/${field} eq null or ${codes.map(code => `${navigation}/${field} eq ${code}`).join(' or ')})`
  } catch {
    signal.throwIfAborted()
    return ''
  }
}
function mappedValue(row: ReportRow, field: string, schema: ReportSchema, labels: Record<string, Record<string, string>>, preserveTime = false, funderLabels?: Map<string, string> | string): unknown {
  const attribute = schema.Attributes.find((column) => column.LogicalName === field)!
  const rawField = attribute.AttributeType === 'Lookup' ? `_${field}_value` : field
  const raw = row[rawField]
  if (raw === null || raw === undefined || raw === '') return null
  if (field === FUNDER_LOOKUP && attribute.AttributeType === 'Lookup') {
    const annotated = funderAnnotation(row)
    if (annotated) return legacyLabel(annotated)
    if (typeof funderLabels === 'string') throw new Error(`Could not verify ${FUNDER_LOOKUP} display labels: ${funderLabels}`)
    const name = funderLabels?.get(cleanGuid(raw))
    if (!name) throw new Error(`Lookup ${FUNDER_LOOKUP} has no display label in the funder master table.`)
    return legacyLabel(name)
  }
  const formatted = row[`${rawField}${FORMATTED_VALUE}`] ?? row[`${field}${FORMATTED_VALUE}`]
  if (attribute.AttributeType === 'Lookup') {
    if (!formatted && raw) throw new Error(`Lookup ${field} has no display label; its GUID must not be interpreted as a funder name.`)
    return formatted ? legacyLabel(String(formatted)) : null
  }
  if (attribute.AttributeType === 'Picklist' || attribute.AttributeTypeName?.Value === 'MultiSelectPicklistType') {
    if (labels[field]) {
      const values = String(raw).split(',').map((value) => labels[field][value.trim()])
      if (values.some((value) => !value)) throw new Error(`Unrecognized backend choice value in ${field}.`)
      return legacyLabel(values.join('|'))
    }
    if (!formatted) throw new Error(`Choices for ${field} could not be decoded; no report from guessed labels.`)
    return legacyLabel(String(formatted).split(';').map((value) => value.trim()).join('|'))
  }
  if (attribute.AttributeType === 'Boolean') return raw ? 'Yes' : 'No'
  if (attribute.AttributeType === 'DateTime') { const value = String(raw).slice(0, 10); if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0001')) throw new Error(`Invalid source date in ${field}.`); return preserveTime ? String(raw) : value }
  return typeof raw === 'string' ? legacyLabel(raw) : raw
}
export async function loadReportSnapshot(required: Record<string, string[]>, mappings: ReportMappings, signal: AbortSignal, progress: (message: string, percent?: number) => void, dateScopes: Record<string, ReportDateScope> = {}, optionalFields: Record<string, string[]> = {}, acceptsServiceProgram?: (program: string) => boolean, scopeFilters?: { serviceHistoryBoundaries?: string[]; serviceHistoryFilter?: (verifiedDateField: string, eligibleEnrollments: ReportRow[]) => string; restrictEnrollments?: boolean; acceptsFunder?: (label: string) => boolean }): Promise<ReportSnapshot> {
  const result: ReportSnapshot = { tables: {}, unavailable: {}, displayIds: {}, warnings: [] }, rawTables: Record<string, { rows: ReportRow[]; schema: ReportSchema; clientLookup?: string }> = {}
  // These are relationship adapters, not actual legacy Dataverse tables.
  const names = Object.keys(required).filter((name) => !['documents', 'Links', 'HouseholdLinks', 'Ref_Dates', 'Ref_ShelterCapacity'].includes(name))
  if (names.some((name) => mappings[name]?.enrollmentLookup) && !names.includes('ProgramEnrollment')) names.unshift('ProgramEnrollment')
  if (names.some((name) => mappings[name]?.clientLookup) && !names.includes('Client_Profile')) names.unshift('Client_Profile')
  if (names.some((name) => mappings[name]?.householdLookup) && !names.includes('Household')) names.unshift('Household')
  const eligibleIds: Record<string, Set<string>> = {}
  const enrollmentClients = new Map<string, string>()
  let funderMasterLabels: Promise<Map<string, string>> | undefined
  const schemas = new Map<string, Promise<ReportSchema>>()
  const tableWarnings: Record<string, string[]> = {}
  function readSchema(alias: string): Promise<ReportSchema> {
    let pending = schemas.get(alias)
    if (!pending) {
      pending = readReportSchema(alias, signal).catch(error => { schemas.delete(alias); throw error })
      schemas.set(alias, pending)
    }
    return pending
  }
  function verifyLookup(schema: ReportSchema, field: string, targetAlias: string): Promise<ReportSchema> {
    return checkLookup(schema, field, targetAlias, signal, alias => readSchema(alias))
  }
  const priority = (name: string) => name === 'Client_Profile' ? 0 : name === 'ProgramEnrollment' ? 1 : name === 'Household' ? 2 : 3
  names.sort((a, b) => priority(a) - priority(b))
  const pendingTables = new Map<string, Promise<void>>()
  let completed = 0
  progress('Preparing report sources…', 0)
  async function readTable(name: string): Promise<void> {
    const warnings: string[] = tableWarnings[name] = []
    signal.throwIfAborted()
    try {
      const mapping = mappings[name]
      if (!mapping) throw new Error(`No current table mapping for ${name}.`)
      for (const relationship of ['clientLookup', 'enrollmentLookup', 'householdLookup'] as const) {
        if (name === 'VOCAForm' && relationship === 'clientLookup') continue
        if (DEFAULT_REPORT_MAPPINGS[name]?.[relationship] && !mapping[relationship]) throw new Error(`${name}: ${relationship} is required for legacy joins. An empty mapping must not silently remove records from the report.`)
      }
      progress(`Verifying ${name} → ${mapping.alias}…`)
      const schema = await readSchema(mapping.alias)
      // Current VOCA forms bind through their enrollment. An older direct
      // profile lookup is read only when it exists and its target is verified.
      const clientLookup = name === 'VOCAForm' && !schema.Attributes.some((attribute) => attribute.LogicalName === mapping.clientLookup)
        ? undefined : mapping.clientLookup
      const activeFilter = reportArchiveFilter(schema, mapping.alias)
      const exclusionFilter = name === 'Client_Profile' ? profileReportExclusionFilter(schema, mapping.alias) : ''
      const wanted = new Set(required[name] || (name === 'Client_Profile' ? ['document_id'] : ['RecordID', 'Program']))
      if (name === 'ProgramEnrollment') { wanted.add('RecordID'); wanted.add('Program') }
      const physical = new Set<string>(['cmps_recordid', REPORT_ARCHIVE_COLUMN])
      if (name === 'Client_Profile') { physical.add(PROFILE_REPORT_EXCLUSION_COLUMN); physical.add(PROFILE_REPORT_LAST_NAME_COLUMN) }
      for (const legacy of wanted) {
        const field = mappingField(mapping, legacy)
        if (!field) throw new Error(`Map legacy column ${name}.${legacy} in Report Mapping Setup.`)
        if (['recordid', 'document_id'].includes(legacy.toLowerCase()) && field !== '$id') throw new Error(`${name}.${legacy} must use $id for GUID-safe relationships, not display text. App Record IDs are shown separately.`)
        if (!field.startsWith('$')) physical.add(field)
        else if (field === '$hours') physical.add('cmps_minutes')
        else if (field === '$funder') {
          for (const column of funderSourceColumns(schema)) physical.add(column)
        }
        else if (!['$id', '$enrollmentLabel'].includes(field)) throw new Error(`Unknown derived reporting field ${field}.`)
      }
      for (const field of physical) if (!IDENTIFIER.test(field) || !schema.Attributes.some((attribute) => attribute.LogicalName === field)) throw new Error(`${name}.${field} is not in current metadata. Correct its mapping before using this section.`)
      if (clientLookup) await verifyLookup(schema, clientLookup, mappings.Client_Profile.alias)
      if (mapping.enrollmentLookup) await verifyLookup(schema, mapping.enrollmentLookup, mappings.ProgramEnrollment.alias)
      if (mapping.householdLookup) await verifyLookup(schema, mapping.householdLookup, mappings.Household.alias)
      const requiredColumns = [...new Set([...wanted].flatMap(legacy => {
        const field = mappingField(mapping, legacy)
        return field === '$funder' ? funderSourceColumns(schema) : field.startsWith('$') ? [] : [field]
      }))]
      let labels: Record<string, Record<string, string>>
      // Supplemental native-report fields must not disable the established
      // cohort when an optional column is absent or cannot be decoded.
      const optional = new Set<string>()
      const optionalColumns = new Map<string, string[]>()
      for (const legacy of optionalFields[name] || []) {
        if (wanted.has(legacy)) continue
        try {
          const field = mappingField(mapping, legacy)
          const columns = field === '$funder' ? funderSourceColumns(schema) : [field]
          if (columns.some((column) => !IDENTIFIER.test(column) || !schema.Attributes.some((attribute) => attribute.LogicalName === column))) throw new Error(`${name}.${legacy}: mapped column ${field || '(not mapped)'} is not in current metadata.`)
          optionalColumns.set(legacy, columns)
        } catch (error) {
          signal.throwIfAborted()
          ;(result.unavailableFields ||= {})[`${name}.${legacy}`] = String((error as Error)?.message || error)
        }
      }
      try {
        labels = await choices(schema, [...new Set([...requiredColumns, ...[...optionalColumns.values()].flat()])], signal)
      } catch {
        signal.throwIfAborted()
        // Required decoding stays strict; isolate a denied optional column.
        labels = await choices(schema, requiredColumns, signal)
        for (const [legacy, columns] of optionalColumns) {
          try { Object.assign(labels, await choices(schema, columns, signal)) }
          catch (error) {
            signal.throwIfAborted()
            ;(result.unavailableFields ||= {})[`${name}.${legacy}`] = String((error as Error)?.message || error)
            optionalColumns.delete(legacy)
          }
        }
      }
      for (const [legacy, columns] of optionalColumns) {
        for (const column of columns) physical.add(column)
        wanted.add(legacy); optional.add(legacy)
      }
      const selects = [...physical].map((field) => schema.Attributes.find((attribute) => attribute.LogicalName === field)?.AttributeType === 'Lookup' ? `_${field}_value` : field)
      if (clientLookup) selects.push(`_${clientLookup}_value`)
      if (mapping.enrollmentLookup) selects.push(`_${mapping.enrollmentLookup}_value`)
      if (mapping.householdLookup) selects.push(`_${mapping.householdLookup}_value`)
      const filters = [activeFilter, exclusionFilter].filter(Boolean)
      if (name === 'Services' && scopeFilters?.serviceHistoryFilter) {
        const field = mappingField(mapping, 'DateofService')
        if (IDENTIFIER.test(field) && schema.Attributes.some(a => a.LogicalName === field && a.AttributeType === 'DateTime')) {
          await pendingTables.get('ProgramEnrollment')
          signal.throwIfAborted()
          const skip = scopeFilters.serviceHistoryFilter(field, result.tables.ProgramEnrollment || [])
          if (skip) filters.push(skip)
        }
      }
      const scope = dateScopes[name]
      if (scope) {
        const start = mappingField(mapping, scope.startField), end = scope.endField ? mappingField(mapping, scope.endField) : ''
        for (const field of [start, ...(scope.endField ? [end] : [])]) if (!IDENTIFIER.test(field) || schema.Attributes.find((attribute) => attribute.LogicalName === field)?.AttributeType !== 'DateTime') throw new Error(`${name}: native report date scope is not mapped to a verified DateTime column.`)
        for (const value of [scope.toExclusive, ...(scope.from ? [scope.from] : [])]) if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('Invalid native report date scope.')
        filters.push(`(${start} eq null or ${start} lt ${scope.toExclusive}T00:00:00Z)`)
        if (scope.from) filters.push(end ? `(${end} eq null or ${end} ge ${scope.from}T00:00:00Z)` : `(${start} eq null or ${start} ge ${scope.from}T00:00:00Z)`)
      }
      // Narrow only verified, decoded picklists used by the source calculation.
      const accepts = name === 'Services' ? scopeFilters?.acceptsFunder : name === 'ProgramEnrollment' && scopeFilters?.restrictEnrollments ? acceptsServiceProgram : undefined
      if (accepts) {
        const field = mappingField(mapping, name === 'Services' ? 'Funder' : 'Program')
        if (schema.Attributes.find(attribute => attribute.LogicalName === field)?.AttributeType === 'Picklist') {
          const codes = Object.entries(labels[field] || {}).filter(([, label]) => accepts(legacyLabel(label))).map(([code]) => code)
          if (codes.length && codes.every(code => /^-?\d+$/.test(code))) filters.push(`(${codes.map(code => `${field} eq ${code}`).join(' or ')})`)
        }
      }
      if (name === 'Services' && mapping.enrollmentLookup && acceptsServiceProgram) {
        const parent = mappings.ProgramEnrollment
        const filter = await enrollmentProgramFilter(schema, mapping.enrollmentLookup, await readSchema(parent.alias), mappingField(parent, 'Program'), acceptsServiceProgram, signal)
        if (filter) filters.push(filter)
      }
      // Request annotations only when a displayed field actually needs a formatted label.
      const formattedValues = [...requiredColumns, ...[...optionalColumns.values()].flat()].some(field => {
        const attr = schema.Attributes.find(column => column.LogicalName === field)
        return attr?.AttributeType === 'Lookup' || (!labels[field] && (attr?.AttributeType === 'Picklist' || attr?.AttributeTypeName?.Value === 'MultiSelectPicklistType'))
      })
      let count = 0
      async function readPages(range = '') {
        const restrictions = [...filters, range].filter(Boolean)
        const parameters = { '$select': [...new Set([schema.PrimaryIdAttribute, ...selects])].join(','), '$orderby': schema.PrimaryIdAttribute + ' asc', ...(restrictions.length ? { '$filter': restrictions.join(' and ') } : {}) }
        return readDataverseRecordPages(organization(), mapping.alias, parameters, !local(), async (parameters, url) => {
          const page = await read(mapping.alias, parameters, signal, url, formattedValues)
          count += payloadRows(page).length
          progress(name + ': ' + count.toLocaleString() + ' records read…')
          return page
        })
      }
      const boundaries = name === 'Services' ? scopeFilters?.serviceHistoryBoundaries : undefined
      const dateField = mappingField(mapping, 'DateofService')
      let records: ReportRow[]
      if (boundaries?.length && IDENTIFIER.test(dateField) && schema.Attributes.some(a => a.LogicalName === dateField && a.AttributeType === 'DateTime')) {
        if (boundaries.length > 3 || boundaries.some((day, index) => !/^\d{4}-\d{2}-\d{2}$/.test(day) || (index > 0 && day <= boundaries[index - 1]))) throw new Error('Invalid service history boundaries.')
        // Disjoint ranges retain undated services, all earlier history and all future rows.
        const dates = boundaries.map(day => day + 'T00:00:00Z')
        const bands = ['(' + dateField + ' eq null or ' + dateField + ' lt ' + dates[0] + ')',
          ...dates.slice(1).map((day, i) => '(' + dateField + ' ge ' + dates[i] + ' and ' + dateField + ' lt ' + day + ')'),
          dateField + ' ge ' + dates[dates.length - 1]]
        const pages = await Promise.all(bands.map(readPages))
        // Restore Dataverse uniqueidentifier order across bands, including equal-date service ties.
        const sorted = pages.flat().map(row => {
          const bytes = cleanGuid(row[schema.PrimaryIdAttribute]).replaceAll('-', '').match(/../g) || []
          const key = [10, 11, 12, 13, 14, 15, 8, 9, 7, 6, 5, 4, 3, 2, 1, 0].map(i => bytes[i]).join('')
          return { row, key }
        })
        records = sorted.sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0).map(entry => entry.row)
      } else records = await readPages()
      // Source reads overlap; no row can enter a report until its linked parents
      // have finished eligibility checks under this user's Dataverse access.
      for (const parent of [clientLookup ? 'Client_Profile' : '', mapping.enrollmentLookup ? 'ProgramEnrollment' : '', mapping.householdLookup ? 'Household' : ''].filter(Boolean)) {
        if (priority(parent) < priority(name)) await pendingTables.get(parent)
        signal.throwIfAborted()
        if (result.unavailable[parent]) throw new Error(`Cannot verify linked ${parent} report eligibility: ${result.unavailable[parent]}`)
      }
      const seen = new Set<string>()
      for (const row of records) { const id = cleanGuid(row[schema.PrimaryIdAttribute]); if (!GUID.test(id) || seen.has(id)) throw new Error(`${name} returned an invalid or repeated row; stopped instead of changing report counts.`); seen.add(id) }
      let archived = 0, excludedParent = 0, excludedProfile = 0, conflictingParents = 0
      const eligible = records.filter((row) => {
        if (reportRowIsArchived(row)) { archived++; return false }
        if (name === 'Client_Profile' && profileIsExcludedFromReports(row)) { excludedProfile++; return false }
        const profile = clientLookup ? cleanGuid(row[`_${clientLookup}_value`]) : '', enrollment = mapping.enrollmentLookup ? cleanGuid(row[`_${mapping.enrollmentLookup}_value`]) : ''
        const household = mapping.householdLookup ? cleanGuid(row[`_${mapping.householdLookup}_value`]) : ''
        if ((name === 'ProgramEnrollment' && !GUID.test(profile)) || (profile && (!GUID.test(profile) || !eligibleIds.Client_Profile?.has(profile))) || (enrollment && (!GUID.test(enrollment) || !eligibleIds.ProgramEnrollment?.has(enrollment))) || (household && (!GUID.test(household) || !eligibleIds.Household?.has(household)))) { excludedParent++; return false }
        if (name === 'VOCAForm' && profile && enrollment && profile !== enrollmentClients.get(enrollment)) {
          conflictingParents++
          return false
        }
        if (name === 'ProgramEnrollment') enrollmentClients.set(cleanGuid(row[schema.PrimaryIdAttribute]), profile)
        return true
      })
      let funderLabels: Map<string, string> | string | undefined
      if (physical.has(FUNDER_LOOKUP) && eligible.some((row) => row[FUNDER_REFERENCE] && !funderAnnotation(row))) {
        try {
          const target = await verifyLookup(schema, FUNDER_LOOKUP, FUNDER_TABLE)
          funderLabels = await (funderMasterLabels ??= readFunderLabels(target, signal))
        } catch (error) {
          signal.throwIfAborted()
          // Decode this alongside each field so optional funding can fail independently.
          funderLabels = String((error as Error)?.message || error)
        }
      }
      const parents = new Map((result.tables.ProgramEnrollment || []).map((row) => [row.RecordID, row]))
      const output: ReportRow[] = []
      let funderFallbacks = 0
      const outputFields = [...wanted].map(legacy => ({ legacy, field: mappingField(mapping, legacy) }))
      for (const raw of eligible) {
        const row: ReportRow = {}
        for (const { legacy, field } of outputFields) {
          if (field === '$id') row[legacy] = cleanGuid(raw[schema.PrimaryIdAttribute])
          else if (field === '$hours') row[legacy] = raw.cmps_minutes === null || raw.cmps_minutes === undefined ? null : Number(raw.cmps_minutes) / 60
          else if (field === '$enrollmentLabel') { const parent = parents.get(cleanGuid(raw[`_${mapping.enrollmentLookup}_value`])); row[legacy] = parent?.Program ? `${parent.Program} | ${result.displayIds[String(parent.RecordID)]}` : null }
          else {
            try {
              if (field === '$funder') {
                if (raw[FUNDER_REFERENCE]) row[legacy] = mappedValue(raw, FUNDER_LOOKUP, schema, labels, false, funderLabels)
                else {
                  row[legacy] = physical.has('cmps_funder') ? mappedValue(raw, 'cmps_funder', schema, labels) : null
                  if (row[legacy]) funderFallbacks++
                }
              } else {
                const time = (name === 'Services' && legacy.toLowerCase() === 'time') || (name === 'Helpline' && legacy.toLowerCase() === 'timeofcontact')
                row[legacy] = legacyDemographicLabel(name, legacy, mappedValue(raw, field, schema, labels, time, funderLabels))
              }
            }
            catch (error) {
              if (!optional.has(legacy)) throw error
              ;(result.unavailableFields ||= {})[`${name}.${legacy}`] = String((error as Error)?.message || error)
              row[legacy] = null
            }
          }
        }
        output.push(row)
      }
      result.tables[name] = output
      rawTables[name] = { rows: eligible, schema, clientLookup }
      eligibleIds[name] = new Set(eligible.map((row) => cleanGuid(row[schema.PrimaryIdAttribute])))
      const sources = result.recordSources ??= {}
      for (const row of eligible) {
        const id = cleanGuid(row[schema.PrimaryIdAttribute])
        result.displayIds[id] = String(row.cmps_recordid || row[schema.PrimaryIdAttribute])
        sources[id] = name
      }
      if (archived) warnings.push(`${name}: ${archived.toLocaleString()} archived records excluded defensively from returned pages.`)
      if (excludedProfile) warnings.push(`Client Profile: ${excludedProfile.toLocaleString()} records marked Exclude from reports = Yes removed, along with their linked records.`)
      if (excludedParent) warnings.push(`${name}: ${excludedParent.toLocaleString()} records excluded because a linked Client Profile or Program Enrollment is archived, missing or ineligible. They are not treated as anonymous/unlinked records.`)
      if (conflictingParents) warnings.push(`${name}: ${conflictingParents.toLocaleString()} records excluded because the direct Client Profile differs from the Program Enrollment client.`)
      if (funderFallbacks) warnings.push(`${name}: ${funderFallbacks.toLocaleString()} verified legacy funder choices used because the new funder lookup is empty. No funder records were changed.`)
    } catch (error) { signal.throwIfAborted(); result.unavailable[name] = String((error as Error)?.message || error) }
    completed++
    progress(`Prepared ${completed} of ${names.length} report sources…`, Math.round(completed / names.length * 85))
  }
  // Start parents first so children can await them without occupying every worker.
  let nextTable = 0
  async function readNextTables() {
    while (nextTable < names.length) {
      const name = names[nextTable++]
      const pending = readTable(name)
      pendingTables.set(name, pending)
      await pending
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, names.length) }, readNextTables))
  signal.throwIfAborted()
  for (const name of names) result.warnings.push(...tableWarnings[name])
  const documents: ReportRow[] = [], links: ReportRow[] = [], householdLinks: ReportRow[] = []
  for (const name of names) {
    const table = rawTables[name]
    if (!table) continue
    const mapping = mappings[name]
    let missing = 0
    for (const row of table.rows) {
      const id = cleanGuid(row[table.schema.PrimaryIdAttribute]), enrollment = cleanGuid(row[`_${mapping.enrollmentLookup}_value`])
      const directProfile = table.clientLookup ? cleanGuid(row[`_${table.clientLookup}_value`]) : ''
      const parent = name === 'VOCAForm' && enrollment ? enrollmentClients.get(enrollment) ?? '' : directProfile
      if (GUID.test(parent)) documents.push({ RecordId: id, ParentId: parent })
      if (mapping.enrollmentLookup && GUID.test(enrollment)) links.push({ LinkFromId: id, LinkToId: enrollment })
      if (mapping.householdLookup) householdLinks.push({ RecordId: id, ClientId: parent, HouseholdId: cleanGuid(row[`_${mapping.householdLookup}_value`]) })
      if ((mapping.clientLookup && !parent && name === 'ProgramEnrollment') || (mapping.enrollmentLookup && !enrollment)) missing++
    }
    if (missing) result.warnings.push(`${name}: ${missing.toLocaleString()} records lack the parent linkage needed by legacy report joins. They are not assigned to a guessed enrollment/program.`)
  }
  result.tables.documents = documents; result.tables.Links = links
  if (names.some((name) => mappings[name]?.householdLookup)) result.tables.HouseholdLinks = householdLinks
  result.unavailable.Ref_Dates = 'Fiscal/month/quarter reference rows are deferred. This section is unavailable, not a zero count.'
  result.unavailable.Ref_ShelterCapacity = 'Budget/capacity reference rows are deferred. No utilization or budget totals are guessed.'
  return result
}
