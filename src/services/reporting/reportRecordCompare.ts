const textOrder = new Intl.Collator('en-US', { numeric: true, sensitivity: 'base' })

function dateOrder(value: string): number | undefined {
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:T.*)?$/.exec(value)
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value)
  if (iso) return Number(iso[1]) * 10000 + Number(iso[2]) * 100 + Number(iso[3])
  if (us) return Number(us[3]) * 10000 + Number(us[1]) * 100 + Number(us[2])
  return undefined
}

export function compareReportRecords(left: unknown, right: unknown): number {
  const a = String(left ?? ''), b = String(right ?? '')
  const aDate = dateOrder(a), bDate = dateOrder(b)
  if (aDate !== undefined && bDate !== undefined) return aDate - bDate
  return textOrder.compare(a, b)
}
