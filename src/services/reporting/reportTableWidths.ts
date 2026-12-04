const widths = new Map<string, Map<number, number>>()
const original = new WeakMap<HTMLElement, string>()
export function tableKey(table: HTMLTableElement): string {
  const root = table.closest('.legacy-report-output')
  const report = root?.querySelector('h3')?.textContent || ''
  const headers = table.tHead?.rows[0] || table.querySelector<HTMLTableRowElement>('tr[data-report-labels]')
  const position = root ? Array.from(root.querySelectorAll('table')).indexOf(table) : 0
  return report + '|' + position + '|' + (table.caption?.textContent || '') + '|' + Array.from(headers?.cells || []).map(cell => cell.textContent?.replace(/[↕↑↓]/g, '').trim()).join('|')

}
export function setReportColumnWidth(table: HTMLTableElement, index: number, width?: number) {
  const key = tableKey(table), saved = widths.get(key) || new Map<number, number>()
  if (width === undefined) saved.delete(index)
  else saved.set(index, Math.round(Math.max(72, Math.min(720, width))))
  widths.set(key, saved)
  for (const row of Array.from(table.rows)) {
    if (Array.from(row.cells).some(cell => cell.colSpan !== 1)) continue
    const cell = row.cells[index]
    if (!cell) continue
    if (!original.has(cell)) original.set(cell, cell.style.cssText)
    if (width === undefined) cell.style.cssText = original.get(cell) || ''
    else Object.assign(cell.style, { width: saved.get(index) + 'px', minWidth: saved.get(index) + 'px', maxWidth: saved.get(index) + 'px', overflowWrap: 'anywhere', whiteSpace: 'normal' })
  }
}
export function restoreReportColumnWidth(table: HTMLTableElement, index: number) {
  const saved = widths.get(tableKey(table))?.get(index)
  if (saved !== undefined) setReportColumnWidth(table, index, saved)
}
export function resetReportWidths(table: HTMLTableElement) {
  for (let i = 0; i < (table.rows[0]?.cells.length || 0); i++) setReportColumnWidth(table, i)
}
export function fitReportWidths(table: HTMLTableElement) {
  const canvas = document.createElement('canvas'), context = canvas.getContext('2d')
  if (!context) return
  context.font = getComputedStyle(table).font
  const count = table.rows[0]?.cells.length || 0
  for (let i = 0; i < count; i++) {
    const values = Array.from(table.rows).filter(row => Array.from(row.cells).every(cell => cell.colSpan === 1)).map(row => row.cells[i]?.textContent || '')
    const longest = Math.max(72, ...values.map(value => context.measureText(value.replace(/[↕↑↓]/g, '')).width + 44))
    setReportColumnWidth(table, i, Math.min(480, longest))
  }
}
