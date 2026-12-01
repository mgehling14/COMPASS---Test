import { useId, useState } from 'react'
import { serviceDrilldownDateError, type ServiceDrilldownDateRange } from './serviceDrilldownDates'

type Props = { value: ServiceDrilldownDateRange; onApply: (range: ServiceDrilldownDateRange) => void; disabled: boolean }
export default function ServiceDrilldownDateFilter({ value, onApply, disabled }: Props) {
  const [draft, setDraft] = useState(value)
  const id = useId()
  const error = serviceDrilldownDateError(draft)
  const pending = draft.startDate !== value.startDate || draft.endDate !== value.endDate
  return <form className="impact-service-date-filter" noValidate onSubmit={(event) => { event.preventDefault(); if (!disabled && !error) onApply({ ...draft }) }}>
    <fieldset disabled={disabled}>
      <legend>Date of Service</legend>
      <div className="impact-service-date-inputs">
        <label><span>Start Date</span><input type="date" required value={draft.startDate} max={draft.endDate || undefined} aria-invalid={!!error} aria-describedby={`${id}-help${error ? ` ${id}-error` : ''}`} onChange={(event) => setDraft((current) => ({ ...current, startDate: event.target.value }))} /></label>
        <label><span>End Date</span><input type="date" required value={draft.endDate} min={draft.startDate || undefined} aria-invalid={!!error} aria-describedby={`${id}-help${error ? ` ${id}-error` : ''}`} onChange={(event) => setDraft((current) => ({ ...current, endDate: event.target.value }))} /></label>
        <button type="submit" className="secondary" disabled={disabled || !!error}>Apply dates</button>
      </div>
      <p className="hint" id={`${id}-help`}>Both dates are included. These dates apply only to Service Drilldown.</p>
      {error ? <p className="error" id={`${id}-error`} role="alert">{error}</p> : pending ? <p className="hint" role="status">Dates changed. Apply dates to update the report.</p> : null}
    </fieldset>
  </form>
}
