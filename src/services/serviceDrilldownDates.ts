export type ServiceDrilldownDateRange = { startDate: string; endDate: string }

function dateKey(date: Date) {
  return `${String(date.getFullYear()).padStart(4, '0')}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}
export function defaultServiceDrilldownDates(now = new Date()): ServiceDrilldownDateRange {
  return { startDate: dateKey(new Date(now.getFullYear(), now.getMonth(), 1)), endDate: dateKey(new Date(now.getFullYear(), now.getMonth() + 1, 0)) }
}
function isDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false
  const timestamp = Date.parse(`${value}T00:00:00Z`)
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === value
}
export function serviceDrilldownDateError(range: ServiceDrilldownDateRange): string {
  if (!range.startDate || !range.endDate) return 'Enter both a start date and an end date.'
  if (!isDate(range.startDate) || !isDate(range.endDate)) return 'Enter valid start and end dates.'
  if (range.startDate > range.endDate) return 'Start date must be on or before end date.'
  if (range.endDate === '9999-12-31') return 'End date is outside the supported range.'
  return ''
}
export function serviceDrilldownDateBounds(range: ServiceDrilldownDateRange) {
  const error = serviceDrilldownDateError(range)
  if (error) throw new Error(error)
  // Add a calendar day in UTC so both entered dates are inclusive, including DST transitions.
  const nextDay = new Date(`${range.endDate}T00:00:00Z`)
  nextDay.setUTCDate(nextDay.getUTCDate() + 1)
  return { from: range.startDate, toExclusive: nextDay.toISOString().slice(0, 10) }
}
