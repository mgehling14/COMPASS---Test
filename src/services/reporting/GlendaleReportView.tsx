import ReportActionIcon from './ReportActionIcon'
import { reportColumnLabel } from './reportColumnLabels'
import { reportDateDisplay, reportTimestampDisplay } from './reportDateDisplay'
import { useState } from 'react'
import { useReportCellEvidence } from './useReportCellEvidence'
import type { OpenReportRecord } from './ReportRowsDialog'
import { GLENDALE_SECTIONS } from './glendalePlan'
import { downloadGlendaleSection } from './glendaleExport'
import { glendaleTables } from './glendaleLayout'
import type { LegacyReportResult } from './reportTypes'

export default function GlendaleReportView({ result, parameters, onOpenRecord }: { onOpenRecord?: OpenReportRecord; result: LegacyReportResult; parameters: Record<string, unknown> }) {
  const [error, setError] = useState('')
  const evidence = useReportCellEvidence(result, onOpenRecord)
  const start = String(parameters.ReportPeriodStart || ''), end = String(parameters.ReportPeriodEnd || '')
  const descriptions: Record<string, string> = { Glendale_Individuals: 'People first counted in the fiscal year.', Glendale_Households: 'Eligible households first counted in the fiscal year.', Glendale_IndividualDemographics: 'Demographics for the people counted above.', Glendale_HouseholdDemographics: 'Demographics of each household’s head.', Glendale_BedNights: 'Completed nights at Faith House.', Glendale_DataNeeds: 'Items that need additional information.' }
  return <div className="legacy-report-output sasp-muskie-output glendale-report-output">
    <h3>City of Glendale Monthly Report - Faith House Shelter</h3>
    <p className="report-generated">{reportDateDisplay(start)} – {reportDateDisplay(end)} · Generated {reportTimestampDisplay(result.generatedAt)}</p>
    <p className="hint">Monthly counts for people, households and bednights at Faith House.</p>

    <p className="legacy-report-unavailable">Household totals use current membership. Changes can affect past reports. People and household totals are separate counts.</p>
    {error ? <p role="alert" className="error">{error}</p> : null}
    <div className="report-panel-grid">{GLENDALE_SECTIONS.map((section) => {
      const dataset = result.datasets[section.name], unavailable = !dataset || dataset.unavailable || !Array.isArray(dataset.rows)
      const tables = unavailable ? [] : glendaleTables(section.name, dataset.rows!)
      return <section className="legacy-report-section report-panel" data-report-layout={tables.some(table => table.columns.length > 4) ? 'wide' : 'compact'} key={section.name}>
        <header className="report-panel-heading"><h4 className="sasp-muskie-section-heading">{section.title}</h4><div className="legacy-report-actions">{(['csv', 'word'] as const).map((format) => <button type="button" className="report-action report-action-link" key={format} aria-label={`Download ${section.title} ${format === 'word' ? 'Word' : 'CSV'}`} disabled={!!unavailable} onClick={() => { if (unavailable || !dataset) return; try { setError(''); downloadGlendaleSection(section.name, dataset, start, end, format) } catch (failure) { setError(String((failure as Error)?.message || failure)) } }}><ReportActionIcon name="download" /><span>{format === 'word' ? 'Word' : 'CSV'}</span></button>)}</div></header><p className="hint">{descriptions[section.name]}</p>
        {unavailable ? <p className="legacy-report-unavailable">{dataset?.unavailable || 'This section was not returned.'} No zero count has been substituted.</p> : <div className="report-table-grid">{tables.map((table, index) => <section className="report-table-card" data-report-layout={table.columns.length > 4 ? 'wide' : 'compact'} key={index}><div className="report-table-title" aria-hidden="true">{table.columns.length <= 4 ? table.caption.split(' · ')[0] : table.caption}</div><div className="legacy-report-scroll"><table className="sasp-muskie-table">{table.caption ? <caption className="report-table-caption">{table.columns.length <= 4 ? table.caption.split(' · ')[0] : table.caption}</caption> : null}<thead><tr>{table.columns.map((column) => <th scope="col" key={column.field} className={table.rows.some(row => typeof row[column.field] === 'number') ? 'sasp-muskie-number' : undefined}>{reportColumnLabel(column.label)}</th>)}</tr></thead><tbody>{table.rows.map((row, rowIndex) => <tr key={rowIndex} className={row.IsTotal ? 'sasp-muskie-total' : undefined}>{table.columns.map((column) => <td key={column.field} className={typeof row[column.field] === 'number' ? 'sasp-muskie-number' : undefined}>{evidence.value(section.name, row, column.field, reportDateDisplay(row[column.field]))}</td>)}</tr>)}</tbody></table></div></section>)}</div>}
      </section>
    })}</div>
    <details className="report-counting-basis"><summary>Counting rules</summary><p>No funder filter. The fiscal year is July 1 through June 30. Every qualifying person is counted individually; households are a separate count. First fiscal-year counts are rebuilt from all programs using the DES rule and one DV Outreach transfer exception. Bed nights are independent of first-year counts.</p>{GLENDALE_SECTIONS.map(section => <p key={section.name}><strong>{section.title}.</strong> {section.description}</p>)}</details>
    {evidence.dialog}
  </div>
}
