import type { ReactNode } from 'react'
import { reportDateDisplay } from './reportDateDisplay'
import { saspDemographicTables } from './saspDemographicLayout'
import { saspCell } from './saspMuskiePlan'
import type { ReportRow } from './reportTypes'

export default function SaspMuskieDemographics({ rows, count = row => saspCell(row, 'Clients') }: { rows: ReportRow[]; count?: (row: ReportRow) => ReactNode }) {
  const period = rows[0], total = rows.find(row => row.Demographic === 'Clients Served' && row.IsTotal)
  return <div className="sasp-muskie-demographics">
    <p className="sasp-muskie-demographic-period">{reportDateDisplay(period.PeriodStart)} – {reportDateDisplay(period.PeriodEnd)}</p>
    <div className="report-table-grid">{saspDemographicTables(rows).map((group) => <section className="report-table-card" key={group.name}><div className="legacy-report-scroll"><table className="sasp-muskie-table sasp-muskie-demographic-table" key={group.name} aria-label={`${reportDateDisplay(period.Period)} ${group.heading}`}>
      <thead><tr><th scope="col">{group.heading}</th><th scope="col" className="sasp-muskie-number">Total</th></tr></thead>
      <tbody>{group.rows.map((row, index) => <tr key={index}><td>{saspCell(row, 'Category')}</td><td className="sasp-muskie-number">{count(row)}</td></tr>)}</tbody>
      {total ? <tfoot><tr className="sasp-muskie-total"><td title="Distinct clients in this period">Total</td><td className="sasp-muskie-number">{count(total)}</td></tr></tfoot> : null}
    </table></div></section>)}</div>
    <p className="hint sasp-muskie-demographic-note">Totals show distinct clients in this period. Multi-selection categories can overlap.</p>
  </div>
}
