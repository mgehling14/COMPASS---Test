/** Display dates consistently without parsing date-only values in the viewer's timezone. */
export function reportDateDisplay(value: unknown): string {
  return String(value ?? '')
    .replace(/\b(\d{4})-(\d{2})-(\d{2})(T(?=\d{2}:)|\b)/g, (_date, year: string, month: string, day: string, time: string | undefined) => `${month}/${day}/${year}${time ? ' ' : ''}`)
    .replace(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g, (_date, month: string, day: string, year: string) => `${month.padStart(2, '0')}/${day.padStart(2, '0')}/${year}`)
}
