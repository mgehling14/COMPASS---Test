const phoenixTimestamp = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Phoenix', month: '2-digit', day: '2-digit', year: 'numeric',
  hour: '2-digit', minute: '2-digit', hour12: true,
})
const isoTimestamp = /\b\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})\b/gi

/** Generated instants use Phoenix time; calendar-only dates never shift days. */
export function reportTimestampDisplay(value: unknown): string {
  const text = String(value ?? '')
  if (!text || /^\d{4}-\d{2}(?:-\d{2})?$/.test(text)) return calendarDates(text)
  const date = value instanceof Date ? value : new Date(text)
  if (!Number.isFinite(date.getTime())) return calendarDates(text)
  const parts = Object.fromEntries(phoenixTimestamp.formatToParts(date).map(part => [part.type, part.value]))
  return `${parts.month}/${parts.day}/${parts.year} ${parts.hour}:${parts.minute} ${parts.dayPeriod} MST`
}
function calendarDates(text: string): string {
  return text
    .replace(/\b(\d{4})-(\d{2})-(\d{2})(T(?=\d{2}:)|\b)/g, (_date, year: string, month: string, day: string, time: string | undefined) => `${month}/${day}/${year}${time ? ' ' : ''}`)
    .replace(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g, (_date, month: string, day: string, year: string) => `${month.padStart(2, '0')}/${day.padStart(2, '0')}/${year}`)
    .replace(/\b(\d{4})-(0[1-9]|1[0-2])\b(?!-\d)/g, (_month, year: string, month: string) => `${month}/${year}`)
}
/** Format report text as well as standalone cells; source/filter values stay ISO. */
export function reportDateDisplay(value: unknown): string {
  return calendarDates(String(value ?? '').replace(isoTimestamp, timestamp => reportTimestampDisplay(timestamp)))
}
