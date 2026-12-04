import { useRef } from 'react'

export default function ColumnResizeHandle() {
  const drag = useRef<{ x: number; width: number } | null>(null)
  const original = useRef(new Map<HTMLElement, string>())
  function resize(handle: HTMLElement, width?: number) {
    const cell = handle.closest('th,td') as HTMLTableCellElement | null
    const table = cell?.closest('table')
    if (!cell || !table || cell.colSpan !== 1) return
    const index = cell.cellIndex
    // Grouped report cells can span columns. Resize only aligned cells.
    for (const row of Array.from(table.rows)) {
      const cells = Array.from(row.cells)
      if (cells.some(entry => entry.colSpan !== 1)) continue
      const target = cells[index]
      if (!target) continue
      if (!original.current.has(target)) original.current.set(target, target.style.cssText)
      if (width === undefined) {
        const saved = original.current.get(target)
        if (saved !== undefined) target.style.cssText = saved
      } else {
        const size = Math.round(Math.max(72, Math.min(720, width))) + 'px'
        target.style.width = size
        target.style.minWidth = size
        target.style.maxWidth = size
        target.style.overflowWrap = 'anywhere'
        target.style.whiteSpace = 'normal'
      }
    }
  }
  return <span className="report-column-resize" role="button" tabIndex={0}
    aria-label="Resize column. Arrow keys adjust width. Enter restores default."
    title="Drag to resize. Double-click to restore default width."
    onClick={event => event.stopPropagation()}
    onDoubleClick={event => { event.preventDefault(); event.stopPropagation(); resize(event.currentTarget) }}
    onKeyDown={event => {
      if (!['ArrowLeft', 'ArrowRight', 'Enter', 'Home'].includes(event.key)) return
      event.preventDefault()
      event.stopPropagation()
      const width = event.currentTarget.parentElement?.getBoundingClientRect().width || 120
      resize(event.currentTarget, event.key === 'Enter' || event.key === 'Home' ? undefined : width + (event.key === 'ArrowRight' ? 24 : -24))
    }}
    onPointerDown={event => {
      event.preventDefault()
      event.stopPropagation()
      drag.current = { x: event.clientX, width: event.currentTarget.parentElement?.getBoundingClientRect().width || 120 }
      event.currentTarget.setPointerCapture(event.pointerId)
    }}
    onPointerMove={event => {
      if (drag.current) resize(event.currentTarget, drag.current.width + event.clientX - drag.current.x)
    }}
    onPointerUp={event => { drag.current = null; event.currentTarget.releasePointerCapture(event.pointerId) }}
    onPointerCancel={() => { drag.current = null }}
  />
}
